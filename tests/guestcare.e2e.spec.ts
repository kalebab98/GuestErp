import { test, expect, type Page } from '@playwright/test';

// These are UI regression tests in an isolated demo, not live Supabase acceptance.
async function signIn(page: Page) {
  await page.goto('/');
  await expect(page.getByText('Demo mode — data is not saved to the live database.')).toBeVisible();
  await page.getByLabel('Staff Email').fill('demo@example.test');
  await page.getByLabel('Password', { exact: true }).fill('demo');
  await page.getByRole('button', { name: 'Sign In', exact: true }).click();
  await expect(page).toHaveURL(/\/staff$/);
}

test.beforeEach(async ({ context }) => {
  // A demo test must never connect to an actual service, even if a developer
  // accidentally leaves credentials in a local environment file.
  await context.route('**/*', route => {
    const url = new URL(route.request().url());
    if (url.hostname === '127.0.0.1' && url.port === '4178') return route.continue();
    return route.abort();
  });
});

test('staff routes require sign-in; incorrect credentials cannot enter', async ({ page }) => {
  await page.goto('/staff/requests');
  await expect(page).toHaveURL(/\/$/);
  await page.getByLabel('Staff Email').fill('demo@example.test');
  await page.getByLabel('Password', { exact: true }).fill('wrong-demo-password');
  await page.getByRole('button', { name: 'Sign In', exact: true }).click();
  await expect(page.getByText('Invalid demo credentials.')).toBeVisible();
  await expect(page).toHaveURL(/\/$/);

  await signIn(page);
  await page.goto('/staff/requests');
  await expect(page.getByText('All Service Requests', { exact: true }).first()).toBeVisible();
  await page.reload();
  await expect(page.getByText('All Service Requests', { exact: true }).first()).toBeVisible();
  await expect(page).toHaveURL(/\/staff\/requests$/);
  const mobileNav = page.getByRole('button', { name: 'Open navigation' });
  if (await mobileNav.isVisible()) await mobileNav.click();
  await page.getByRole('button', { name: 'Sign Out' }).filter({ visible: true }).click();
  await expect(page).toHaveURL(/\/$/);
  await page.goto('/staff/requests');
  await expect(page).toHaveURL(/\/$/);
});

test('permanent QR requires the stay code and isolates requests across apartments and replacement stays', async ({ page, context }, testInfo) => {
  await signIn(page);
  await page.goto('/staff/qr-codes');
  const cardA = page.locator('.porcelain-card').filter({ has: page.getByText('Apt 1A', { exact: true }) });
  const cardB = page.locator('.porcelain-card').filter({ has: page.getByText('Apt 1B', { exact: true }) });
  const linkA = cardA.getByTitle('Open Guest Portal');
  const linkB = cardB.getByTitle('Open Guest Portal');
  await expect(linkA).toHaveAttribute('href', /\/portal\?unit=1A$/);
  await expect(linkB).toHaveAttribute('href', /\/portal\?unit=1B$/);
  const codeButtonA = cardA.getByRole('button', {name: 'Copy stay access code for apartment 1A'});
  const codeButtonB = cardB.getByRole('button', {name: 'Copy stay access code for apartment 1B'});
  await expect(codeButtonA).toHaveText(/^\d{4}$/);
  await expect(codeButtonB).toHaveText(/^\d{4}$/);
  const codeA = (await codeButtonA.textContent())!.trim();
  const codeB = (await codeButtonB.textContent())!.trim();
  await page.reload();
  await expect(codeButtonA).toHaveText(codeA);
  await expect(linkA).toHaveAttribute('href', /\/portal\?unit=1A$/);
  const urlA = (await linkA.getAttribute('href'))!;
  const urlB = (await linkB.getAttribute('href'))!;

  const guest = await context.newPage();
  await guest.goto(urlA);
  await expect(guest.getByLabel('Stay access code')).toBeVisible();
  await expect(guest.getByRole('heading', {name: 'How can we help?'})).toHaveCount(0);
  await guest.getByLabel('Stay access code').fill(codeA);
  await guest.getByRole('button', {name: 'Unlock Guest Portal'}).click();
  const services = guest.locator('section').filter({ has: guest.getByRole('heading', { name: 'How can we help?' }) });
  await expect(services).toBeVisible();
  const stayPanel = guest.getByRole('region', {name: 'Your stay'});
  if (testInfo.project.name.startsWith('Desktop')) {
    await expect(stayPanel).toBeVisible();
    const serviceBounds = (await services.boundingBox())!;
    const stayBounds = (await stayPanel.boundingBox())!;
    expect(stayBounds.x).toBeGreaterThanOrEqual(serviceBounds.x + serviceBounds.width - 1);
    expect(Math.abs(stayBounds.y - serviceBounds.y)).toBeLessThan(10);
  } else {
    await expect(stayPanel).not.toBeVisible();
  }
  expect(await guest.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  if (process.env.GUESTCARE_QA_SCREENSHOTS === '1') await guest.screenshot({path: testInfo.outputPath('guest-portal.png'), fullPage: true, animations: 'disabled'});
  await services.getByRole('button', { name: /Maintenance/ }).click();
  const title = 'QA browser maintenance request';
  await guest.getByPlaceholder('Describe your main issue or request...').fill(title);
  await guest.getByLabel('Attach request photos').setInputFiles({name:'repair.png',mimeType:'image/png',buffer:Buffer.from('iVBORw0KGgoAAAANSUhEUgAAABQAAAAMCAIAAADtbgqsAAAAGUlEQVR4nGPk93FgIBcwka1zVPOoZpprBgDfCACzmJoTRwAAAABJRU5ErkJggg==','base64')});
  await expect(guest.getByAltText('repair.jpg',{exact:true})).toBeVisible();
  await guest.getByRole('button', { name: 'Send Request' }).click();
  await expect(guest.getByText(/Request sent \(/)).toBeVisible();
  await guest.goto('/portal/requests');
  await expect(guest.getByText(title, { exact: true }).filter({ visible: true }).first()).toBeVisible();
  await guest.reload();
  await expect(guest.getByText(title, { exact: true }).filter({ visible: true }).first()).toBeVisible();

  const ticketCard = guest.getByRole('heading', { name: title, exact: true }).locator('../..');
  if (!(await ticketCard.getByLabel('Write a message to staff').isVisible())) {
    await guest.getByRole('heading', { name: title, exact: true }).click();
  }
  await expect(ticketCard.getByRole('button',{name:'View photo repair.jpg'})).toBeVisible();
  await ticketCard.getByRole('button',{name:'View photo repair.jpg'}).click();
  await expect(guest.getByRole('dialog',{name:'repair.jpg'})).toBeVisible();
  await guest.getByRole('button',{name:'Close photo'}).click();
  await ticketCard.getByLabel('Write a message to staff').fill('QA guest hello');
  await ticketCard.getByRole('button', {name: 'Send message'}).click();
  await expect(ticketCard.getByText('QA guest hello', {exact:true})).toBeVisible();

  const otherGuest = await context.newPage();
  await otherGuest.goto(urlB);
  await otherGuest.getByLabel('Stay access code').fill(codeA);
  await otherGuest.getByRole('button', {name: 'Unlock Guest Portal'}).click();
  await expect(otherGuest.getByRole('alert')).toBeVisible();
  await otherGuest.getByLabel('Stay access code').fill(codeB);
  await otherGuest.getByRole('button', {name: 'Unlock Guest Portal'}).click();
  await expect(otherGuest.getByRole('heading', { name: 'How can we help?' })).toBeVisible();
  await otherGuest.goto('/portal/requests');
  await expect(otherGuest.getByText('Apt 1B', { exact: true })).toBeVisible();
  await expect(otherGuest.getByText(title, { exact: true })).toHaveCount(0);

  await page.goto('/staff/requests');
  await page.getByPlaceholder(/Search by ticket/).fill(title);
  await expect(page.getByText(title, { exact: true }).filter({ visible: true }).first()).toBeVisible();
  await page.reload();
  await page.getByPlaceholder(/Search by ticket/).fill(title);
  await expect(page.getByText(title, { exact: true }).filter({ visible: true }).first()).toBeVisible();

  // Reply defaults to the guest-visible channel; private notes are a separate draft.
  await page.getByRole('button', {name: 'Reply', exact: true}).filter({visible:true}).click();
  const drawer = page.getByRole('dialog', {name: 'Request details and messages'});
  await expect(drawer.getByText('QA guest hello', {exact:true})).toBeVisible();
  await expect(drawer.getByRole('button',{name:'View photo repair.jpg'})).toBeVisible();
  await drawer.getByRole('button',{name:'View photo repair.jpg'}).click();
  await expect(page.getByRole('dialog',{name:'repair.jpg'})).toBeVisible();
  await page.getByRole('button',{name:'Close photo'}).click();
  await expect(drawer.getByRole('button', {name: 'Reply to guest'})).toHaveAttribute('aria-pressed','true');
  await drawer.getByLabel('Message to guest').fill('QA staff public reply');
  await drawer.getByRole('button', {name:'Internal note', exact:true}).click();
  await drawer.getByLabel('Private staff note').fill('QA staff private note');
  await drawer.getByRole('button', {name:'Reply to guest'}).click();
  await expect(drawer.getByLabel('Message to guest')).toHaveValue('QA staff public reply');
  await drawer.getByRole('button', {name:'Send reply'}).click();
  await expect(drawer.getByText('Reply sent to guest.',{exact:true})).toBeVisible();
  await expect(drawer.getByText('QA staff public reply',{exact:true})).toBeVisible();
  await drawer.getByRole('button', {name:'Internal note', exact:true}).click();
  await expect(drawer.getByLabel('Private staff note')).toHaveValue('QA staff private note');
  await drawer.getByRole('button', {name:'Save note'}).click();
  await expect(drawer.getByText('Private note saved.',{exact:true})).toBeVisible();
  await drawer.getByRole('button', {name:'Close request details'}).click();

  await guest.getByRole('button', {name:'Refresh'}).click();
  await expect(guest.getByRole('heading',{name:title,exact:true})).toBeVisible();
  if (!(await ticketCard.getByText('QA staff public reply', {exact:true}).isVisible())) {
    await guest.getByRole('heading', {name:title,exact:true}).click();
  }
  await expect(ticketCard.getByText('QA staff public reply', {exact:true})).toBeVisible();
  await expect(ticketCard.getByText('QA staff private note',{exact:true})).toHaveCount(0);
  await guest.goto('/portal');
  await expect(guest.getByRole('button',{name:'Open latest staff reply'})).toBeVisible();
  await guest.getByRole('button',{name:'Open latest staff reply'}).click();
  await expect(guest).toHaveURL(/\/portal\/requests\?request=/);
  await expect(ticketCard.getByText('QA staff public reply',{exact:true})).toBeVisible();
  if (process.env.GUESTCARE_QA_SCREENSHOTS === '1') await guest.screenshot({path:testInfo.outputPath('guest-messages.png'), fullPage:true, animations:'disabled'});
  await otherGuest.reload();
  await expect(otherGuest.getByText('Apt 1B', {exact:true})).toBeVisible();
  await expect(otherGuest.getByText('QA staff public reply',{exact:true})).toHaveCount(0);

  await page.getByRole('button', { name: 'Update', exact: true }).filter({ visible: true }).click();
  await page.getByLabel('Workflow Status').selectOption('in_progress');
  await page.getByRole('button', { name: 'Update Status' }).click();
  await expect(page.getByText('In Progress', { exact: true }).filter({ visible: true }).first()).toBeVisible();
  await guest.reload();
  const ticket = guest.getByRole('heading', { name: title, exact: true }).locator('..');
  await expect(ticket.getByText('In Progress', { exact: true })).toBeVisible();

  await page.goto('/staff/qr-codes');
  await cardA.getByTitle('Edit Apt 1A Guest & Stay').click();
  await page.getByLabel('Guest Full Name').fill('Replacement QA Guest');
  await page.getByRole('button', {name: 'Save Stay Changes'}).click();
  await expect(cardA.getByText('Replacement QA Guest', {exact:true})).toBeVisible();
  await expect(linkA).toHaveAttribute('href', urlA);
  await expect(codeButtonA).not.toHaveText(codeA);
  const newCode = (await codeButtonA.textContent())!.trim();
  await guest.goto(urlA);
  await expect(guest.getByLabel('Stay access code')).toBeVisible();
  await guest.getByLabel('Stay access code').fill(codeA);
  await guest.getByRole('button', {name:'Unlock Guest Portal'}).click();
  await expect(guest.getByRole('alert')).toBeVisible();
  await guest.getByLabel('Stay access code').fill(newCode);
  await guest.getByRole('button', {name:'Unlock Guest Portal'}).click();
  await expect(guest.getByText(/Good (morning|afternoon|evening), Replacement/).first()).toBeVisible();
  await guest.goto('/portal/requests');
  await expect(guest.getByText(title,{exact:true})).toHaveCount(0);
});

test('direct desk chat is independent of service tickets and category photos are staff-editable', async ({page,context})=>{
  await signIn(page);
  await page.goto('/staff/portal-config');
  await page.getByRole('button',{name:/^Categories \(/}).click();
  await page.getByRole('button',{name:'Edit category Housekeeping'}).click();
  // Small valid PNG: exercise the demo upload path without external media.
  await page.getByLabel('Category picture',{exact:true}).setInputFiles({name:'category.png',mimeType:'image/png',buffer:Buffer.from('iVBORw0KGgoAAAANSUhEUgAAABQAAAAMCAIAAADtbgqsAAAAGUlEQVR4nGPk93FgIBcwka1zVPOoZpprBgDfCACzmJoTRwAAAABJRU5ErkJggg==','base64')});
  await page.getByRole('button',{name:'Save Category'}).click();
  await expect(page.getByRole('button',{name:'Edit category Housekeeping'})).toBeVisible();
  await page.goto('/staff/qr-codes');
  const a=page.locator('.porcelain-card').filter({has:page.getByText('Apt 1A',{exact:true})});
  const b=page.locator('.porcelain-card').filter({has:page.getByText('Apt 1B',{exact:true})});
  const codeA=(await a.getByRole('button',{name:'Copy stay access code for apartment 1A'}).textContent())!.trim();
  const codeB=(await b.getByRole('button',{name:'Copy stay access code for apartment 1B'}).textContent())!.trim();
  const urlA=(await a.getByTitle('Open Guest Portal').getAttribute('href'))!;
  const urlB=(await b.getByTitle('Open Guest Portal').getAttribute('href'))!;
  const guest=await context.newPage();
  await guest.goto(urlA);
  await guest.getByLabel('Stay access code').fill(codeA);
  await guest.getByRole('button',{name:'Unlock Guest Portal'}).click();
  const service=guest.locator('#service-categories-section').getByRole('button',{name:/Housekeeping/});
  await expect(service).toBeVisible();
  await expect(service.locator('img')).toHaveAttribute('src',/^data:image\/png;base64,/);
  await guest.getByRole('button',{name:'Messages',exact:true}).filter({visible:true}).click();
  await expect(guest.getByRole('heading',{name:'Message Front Desk'})).toBeVisible();
  await guest.getByLabel('Write a message').fill('QA direct question without ticket');
  await guest.getByRole('button',{name:'Send',exact:true}).click();
  await expect(guest.getByText('QA direct question without ticket',{exact:true})).toBeVisible();
  await page.goto('/staff/messages');
  await expect(page.getByRole('heading',{name:'Guest Messages',level:1})).toBeVisible();
  await page.getByRole('button',{name:/1A.*QA direct question without ticket/}).click();
  await expect(page.getByLabel('Conversation',{exact:true}).getByText('QA direct question without ticket',{exact:true})).toBeVisible();
  await page.getByLabel('Write a message').fill('QA reply from reception');
  await page.getByRole('button',{name:'Send',exact:true}).click();
  await expect(page.getByLabel('Conversation',{exact:true}).getByText('QA reply from reception',{exact:true})).toBeVisible();
  await guest.getByRole('button',{name:'Refresh messages'}).click();
  await expect(guest.getByText('QA reply from reception',{exact:true})).toBeVisible();
  await guest.reload();
  await expect(guest.getByText('QA reply from reception',{exact:true})).toBeVisible();
  const other=await context.newPage();
  await other.goto(urlB);
  await other.getByLabel('Stay access code').fill(codeB);
  await other.getByRole('button',{name:'Unlock Guest Portal'}).click();
  await other.getByRole('button',{name:'Messages',exact:true}).filter({visible:true}).click();
  await expect(other.getByRole('heading',{name:'Start a conversation'})).toBeVisible();
  await expect(other.getByText('QA reply from reception',{exact:true})).toHaveCount(0);
});
