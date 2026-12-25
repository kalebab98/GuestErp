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

test('front desk opens a contact chooser and feedback is removed from the mobile dock', async ({page,context},testInfo) => {
  await signIn(page);
  await page.goto('/staff/settings');
  const phone = page.getByLabel('Front Desk Phone Number', {exact: true});
  const whatsapp = page.getByLabel('Front Desk WhatsApp', {exact: true});
  await phone.fill('+1 (202) 555-0142');
  await whatsapp.fill('+1 (202) 555-0143');
  await page.getByRole('button',{name:'Save All Settings'}).click();
  await expect(page.getByText('All settings saved live')).toBeVisible();
  await page.goto('/staff/qr-codes');
  const room = page.locator('.porcelain-card').filter({has:page.getByText('Apt 1A',{exact:true})});
  const code = (await room.getByRole('button',{name:'Copy stay access code for apartment 1A'}).textContent())!.trim();
  const url = (await room.getByTitle('Open Guest Portal').getAttribute('href'))!;
  const guest = await context.newPage();
  await guest.goto(url);
  await guest.getByLabel('Stay access code').fill(code);
  await guest.getByRole('button',{name:'Unlock Guest Portal'}).click();
  await expect(guest.getByRole('heading',{name:'How can we help?'})).toBeVisible();

  const dialog = guest.getByRole('dialog',{name:'Contact Front Desk'});
  const checkOptions = async () => {
    await expect(dialog).toBeVisible();
    await expect(dialog.getByRole('link',{name:/Phone call/})).toHaveAttribute('href','tel:+12025550142');
    const waLink = dialog.getByRole('link',{name:/WhatsApp/});
    await expect(waLink).toHaveAttribute('href',/^https:\/\/wa\.me\/12025550143\?text=/);
    expect(new URL((await waLink.getAttribute('href'))!).searchParams.get('text')).toContain('Apt 1A.');
    await expect(waLink).toHaveAttribute('target','_blank');
    expect(await guest.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  };
  const headerContact = guest.locator('header').getByRole('button',{name:'Front Desk',exact:true});
  await headerContact.click();
  await checkOptions();
  await guest.keyboard.press('Escape');
  await expect(dialog).not.toBeVisible();
  await expect(headerContact).toBeFocused();

  const mobile = testInfo.project.name.startsWith('Mobile');
  const dock = guest.getByRole('navigation',{name:'Guest Navigation'});
  if (mobile) {
    await expect(dock.getByRole('button')).toHaveCount(4);
    await expect(dock.getByRole('button',{name:'Feedback',exact:true})).toHaveCount(0);
    await dock.getByRole('button',{name:'Front Desk',exact:true}).click();
    await checkOptions();
    await dialog.getByRole('button',{name:'Close contact options'}).click();
    await expect(dialog).not.toBeVisible();
    await dock.getByRole('button',{name:/Requests/}).click();
  } else {
    await guest.locator('header').getByRole('button',{name:/My Requests/}).click();
  }
  await expect(guest.getByRole('heading',{name:'My Requests & History'})).toBeVisible();
  await expect(dock.getByRole('button',{name:'Feedback',exact:true})).toHaveCount(0);
  const requestsContact = mobile ? dock.getByRole('button',{name:'Front Desk',exact:true}) : guest.getByRole('button',{name:'Front Desk',exact:true});
  await requestsContact.click();
  await checkOptions();
  await dialog.getByRole('button',{name:'Close contact options'}).click();
  await expect(dialog).not.toBeVisible();

  // Clearing the WhatsApp setting must not leave a fake or stale clickable number.
  await page.goto('/staff/settings');
  await page.getByLabel('Front Desk WhatsApp',{exact:true}).fill('');
  await page.getByRole('button',{name:'Save All Settings'}).click();
  await expect(page.getByText('All settings saved live')).toBeVisible();
  await guest.reload();
  await requestsContact.click();
  await expect(dialog.getByRole('link',{name:/Phone call/})).toHaveAttribute('href','tel:+12025550142');
  await expect(dialog.getByRole('link',{name:/WhatsApp/})).toHaveCount(0);
  await expect(dialog.getByText('Not configured')).toBeVisible();
});

test('remembered guest survives closing tabs, returns from the homepage, and locks on sign-out or revoked stay', async ({page,context}) => {
  await signIn(page);
  await page.goto('/staff/qr-codes');
  const cardA = page.locator('.porcelain-card').filter({has:page.getByText('Apt 1A',{exact:true})});
  const codeButton = cardA.getByRole('button',{name:'Copy stay access code for apartment 1A'});
  const code = (await codeButton.textContent())!.trim();
  const url = (await cardA.getByTitle('Open Guest Portal').getAttribute('href'))!;
  const key = 'guestcare_remembered_stay_v1';
  let guest = await context.newPage();
  await guest.goto(url);
  await guest.getByLabel('Stay access code').fill(code);
  await guest.getByRole('button',{name:'Unlock Guest Portal'}).click();
  await expect(guest.getByRole('heading',{name:'How can we help?'})).toBeVisible();
  const saved = await guest.evaluate(k=>JSON.parse(localStorage.getItem(k)!),key);
  expect(Object.keys(saved).sort()).toEqual(['token','unit']);
  expect(saved.token).toMatch(/^[a-f0-9]{64}$/);
  expect(saved.unit).toBe('1A');
  // A newly opened tab has no previous sessionStorage at all.
  await guest.close();
  guest = await context.newPage();
  await guest.goto('/');
  expect(await guest.evaluate(()=>sessionStorage.getItem('guestcare_token'))).toBeNull();
  await guest.getByRole('button',{name:'Continue to Guest Portal'}).click();
  await expect(guest.getByRole('heading',{name:'How can we help?'})).toBeVisible();
  await expect(guest.getByLabel('Stay access code')).toHaveCount(0);

  const requests = await context.newPage();
  await requests.goto('/portal/requests');
  await expect(requests.getByRole('heading',{name:'My Requests & History'})).toBeVisible();
  await expect(requests.getByText('Apt 1A',{exact:true})).toBeVisible();
  const messages = await context.newPage();
  await messages.goto('/portal/messages');
  await expect(messages.getByRole('heading',{name:'Message Front Desk'})).toBeVisible();
  await expect(messages.getByText(/Apartment 1A/)).toBeVisible();
  await messages.getByLabel('Write a message').fill('QA message after returning');
  await messages.getByRole('button',{name:'Send',exact:true}).click();
  await expect(messages.getByText('QA message after returning',{exact:true})).toBeVisible();

  await guest.getByRole('button',{name:'Sign out on this device'}).click();
  await expect(guest.getByLabel('Stay access code')).toBeVisible();
  await expect(requests.getByLabel('Stay access code')).toBeVisible();
  await expect(messages.getByLabel('Stay access code')).toBeVisible();
  expect(await guest.evaluate(k=>localStorage.getItem(k),key)).toBeNull();
  await requests.close();
  await messages.close();

  await guest.getByLabel('Stay access code').fill(code);
  await guest.getByRole('button',{name:'Unlock Guest Portal'}).click();
  await expect(guest.getByRole('heading',{name:'How can we help?'})).toBeVisible();
  // The same browser cannot silently enter a different apartment's QR.
  const other = await context.newPage();
  await other.goto('/portal?unit=1B');
  await expect(other.getByLabel('Stay access code')).toBeVisible();
  await expect(other.getByText('Welcome to Apartment 1B')).toBeVisible();
  await other.goto('/portal/requests');
  await expect(other.getByLabel('Stay access code')).toBeVisible();
  await expect(other.getByText('Welcome to Apartment 1B')).toBeVisible();
  await other.close();

  await guest.close();
  page.once('dialog',dialog=>dialog.accept());
  await cardA.getByTitle('Reset stay access code').click();
  await expect(codeButton).not.toHaveText(code);
  const resetCode = (await codeButton.textContent())!.trim();
  guest = await context.newPage();
  await guest.goto('/portal');
  await expect(guest.getByLabel('Stay access code')).toBeVisible();
  expect(await guest.evaluate(k=>localStorage.getItem(k),key)).toBeNull();
  await guest.getByLabel('Stay access code').fill(resetCode);
  await guest.getByRole('button',{name:'Unlock Guest Portal'}).click();
  await expect(guest.getByRole('heading',{name:'How can we help?'})).toBeVisible();
  await guest.close();

  await cardA.getByTitle('Edit Apt 1A Guest & Stay').click();
  await page.getByLabel('Stay Status',{exact:true}).selectOption('checked_out');
  await page.getByRole('button',{name:'Save Stay Changes'}).click();
  await expect(cardA.getByText('Vacant',{exact:false}).first()).toBeVisible();
  guest = await context.newPage();
  await guest.goto('/portal');
  await expect(guest.getByLabel('Stay access code')).toBeVisible();
  expect(await guest.evaluate(k=>localStorage.getItem(k),key)).toBeNull();
});

test('prominent returning guest, translated stay guide and service fees, locale survives navigation', async ({page,context})=>{
  // Use the exact database seed as a demo fixture; never access or write production.
  const {readFile}=await import('node:fs/promises');
  const sql=await readFile('supabase/migrations/20261226000012_stadium_stay_guide.sql','utf8');
  const guide=JSON.parse(sql.split('$guide$')[1]);
  await signIn(page);
  await page.goto('/staff/qr-codes');
  const card=page.locator('.porcelain-card').filter({has:page.getByText('Apt 1A',{exact:true})});
  const code=(await card.getByRole('button',{name:'Copy stay access code for apartment 1A'}).textContent())!.trim();
  const guest=await context.newPage();
  await guest.goto('/portal?unit=1A');
  // Populate demo settings before reload and authentication.
  await guest.evaluate(guide=>{
    const key='guestcare_config_branding_v1';
    const current=JSON.parse(localStorage.getItem(key)||'{}');
    localStorage.setItem(key,JSON.stringify({...current,stayGuide:guide}));
  },guide);
  await guest.reload();
  await guest.getByLabel('Stay access code').fill(code);
  await guest.getByRole('button',{name:'Unlock Guest Portal'}).click();
  await expect(guest.getByRole('heading',{name:'How can we help?'})).toBeVisible();
  await expect(guest.getByRole('button',{name:/House rules & service fees/})).toBeVisible();
  await guest.getByRole('button',{name:/House rules & service fees/}).click();
  await expect(guest.getByText('Extra laundry load: $10 (1,600 ETB) per load.',{exact:false})).toBeVisible();
  await expect(guest.getByText('Lost key card replacement fee: $30 (5,000 ETB).',{exact:false})).toBeVisible();
  await guest.getByRole('button',{name:'Close modal'}).click();
  await guest.getByLabel('Language',{exact:true}).selectOption('fr');
  await expect(guest.getByRole('heading',{name:'Comment pouvons-nous vous aider ?'})).toBeVisible();
  await guest.getByRole('button',{name:/Règlement et tarifs/}).click();
  await expect(guest.getByText(/Lessive supplémentaire : 10 \$/)).toBeVisible();
  await guest.getByRole('button',{name:'Fermer',exact:true}).click();
  await guest.getByRole('button',{name:/Blanchisserie/}).first().click();
  await expect(guest.getByText('Informations et tarifs',{exact:true})).toBeVisible();
  await expect(guest.getByRole('button',{name:'Envoyer la demande'})).toBeVisible();
  await guest.getByRole('button',{name:'Annuler'}).click();
  await guest.getByRole('combobox',{name:'Langue'}).selectOption('ar');
  await expect(guest.locator('html')).toHaveAttribute('dir','rtl');
  await expect(guest.getByRole('heading',{name:'كيف يمكننا مساعدتك؟'})).toBeVisible();
  expect(await guest.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth)).toBe(true);
  await guest.goto('/portal/messages');
  await expect(guest.getByRole('heading',{name:'راسل الاستقبال'})).toBeVisible();
  await guest.reload();
  await expect(guest.locator('html')).toHaveAttribute('lang','ar');
  await guest.goto('/');
  const resume=guest.getByRole('button',{name:'متابعة إلى بوابة الضيوف'});
  await expect(resume).toBeVisible();
  const resumeBox=(await resume.boundingBox())!;
  const staffBox=(await guest.getByLabel('Staff Email').boundingBox())!;
  expect(resumeBox.y).toBeLessThan(staffBox.y);
  await resume.click();
  await expect(guest.getByRole('heading',{name:'كيف يمكننا مساعدتك؟'})).toBeVisible();
  await guest.getByRole('combobox',{name:'اللغة'}).selectOption('am');
  await expect(guest.getByRole('heading',{name:'እንዴት እንርዳዎት?'})).toBeVisible();
  await guest.close();
});
