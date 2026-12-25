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

test('permanent QR requires the stay code and isolates requests across apartments and replacement stays', async ({ page, context }) => {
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
  await expect(codeButtonA).toHaveText(/^[A-Z2-9]{4}-[A-Z2-9]{4}-[A-Z2-9]{4}$/);
  await expect(codeButtonB).toHaveText(/^[A-Z2-9]{4}-[A-Z2-9]{4}-[A-Z2-9]{4}$/);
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
  await services.getByRole('button', { name: /Housekeeping/ }).click();
  const title = 'QA browser housekeeping request';
  await guest.getByPlaceholder('Describe your main issue or request...').fill(title);
  await guest.getByRole('button', { name: 'Send Request' }).click();
  await expect(guest.getByText(/Request sent \(/)).toBeVisible();
  await guest.goto('/portal/requests');
  await expect(guest.getByText(title, { exact: true }).filter({ visible: true }).first()).toBeVisible();
  await guest.reload();
  await expect(guest.getByText(title, { exact: true }).filter({ visible: true }).first()).toBeVisible();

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
