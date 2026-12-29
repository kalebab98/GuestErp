import {test, expect, type Page} from '@playwright/test';

test.beforeEach(async ({context})=>{
  // Mobile checks are synthetic, never send requests or chat to live guests/Telegram.
  await context.route(/^https?:\/\//, route => {
    const url = new URL(route.request().url());
    return url.hostname === '127.0.0.1' && url.port === '4181' ? route.continue() : route.abort();
  });
});

async function assertNoOverflow(page:Page) {
  await expect.poll(()=>page.evaluate(()=>document.documentElement.scrollWidth-window.innerWidth)).toBeLessThanOrEqual(1);
}

async function assertTouchSize(page:Page) {
  const dock=page.getByRole('navigation',{name:'Guest Navigation'});
  await expect(dock).toBeVisible();
  for(const button of await dock.getByRole('button').all()) {
    const box=await button.boundingBox();
    expect(box?.height).toBeGreaterThanOrEqual(44);
    expect(box?.width).toBeGreaterThanOrEqual(44);
  }
  const bounds=await dock.boundingBox();
  expect(bounds!.y+bounds!.height).toBeLessThanOrEqual(page.viewportSize()!.height);
}

test('passwordless portal, responsive navigation, translated layout, and contact sheet',async({page},testInfo)=>{
  await page.goto('/portal?unit=1A');
  await expect(page.getByRole('heading',{name:'How can we help?'})).toBeVisible();
  await assertNoOverflow(page);
  await assertTouchSize(page);
  const search=page.getByRole('textbox',{name:'Search guest services and information'});
  expect(await search.evaluate(e=>parseFloat(getComputedStyle(e).fontSize))).toBeGreaterThanOrEqual(16);
  if (process.env.GUESTCARE_MOBILE_SCREENSHOTS === '1') await page.screenshot({path:testInfo.outputPath('guest-home.png'),animations:'disabled'});
  const select=page.locator('.guest-language-picker select');
  for(const language of ['de','ar','zh-CN','en']){
    await select.selectOption(language);
    await expect(page.locator('html')).toHaveAttribute('lang',language);
    await assertNoOverflow(page);
  }
  const dock=page.getByRole('navigation',{name:'Guest Navigation'});
  await dock.getByRole('button',{name:'Front Desk',exact:true}).click();
  const contact=page.getByRole('dialog',{name:'Contact Front Desk'});
  await expect(contact).toBeVisible();
  await expect(contact.getByText('Phone call',{exact:true})).toBeVisible();
  await expect(contact.getByText('WhatsApp',{exact:true})).toBeVisible();
  await contact.getByRole('button',{name:'Close contact options'}).click();
  await expect(contact).not.toBeVisible();
  await dock.getByRole('button',{name:'Requests',exact:true}).click();
  await expect(page.getByRole('heading',{name:'My Requests & History'})).toBeVisible();
  await assertNoOverflow(page);
  await expect(page.getByRole('navigation').getByRole('button',{name:'Requests'})).toHaveAttribute('aria-current','page');
});

test('service sheet, photo attachment, chat, and keyboard-sized viewport',async({page},testInfo)=>{
  await page.goto('/portal?unit=1A');
  await page.getByRole('button',{name:/Maintenance Plumbing/}).click();
  const modal=page.getByRole('dialog',{name:'Maintenance',exact:true});
  await expect(modal).toBeVisible();
  const title=modal.getByLabel('General issue / What do you need?');
  await title.fill('Mobile QA repair');
  expect(await title.evaluate(e=>parseFloat(getComputedStyle(e).fontSize))).toBeGreaterThanOrEqual(16);
  await modal.getByLabel('Additional note (optional)').fill('Synthetic test only');
  await modal.getByLabel('Attach request photos').setInputFiles({name:'repair.png',mimeType:'image/png',buffer:Buffer.from('iVBORw0KGgoAAAANSUhEUgAAABQAAAAMCAIAAADtbgqsAAAAGUlEQVR4nGPk93FgIBcwka1zVPOoZpprBgDfCACzmJoTRwAAAABJRU5ErkJggg==','base64')});
  await expect(modal.getByAltText('repair.jpg')).toBeVisible();
  await assertNoOverflow(page);
  const original=page.viewportSize()!;
  // Shrink the viewport while a form field is focused. This is a layout
  // regression check, not an actual iOS keyboard or hardware simulation.
  await modal.getByLabel('Additional note (optional)').focus();
  await page.setViewportSize({width:original.width,height:Math.max(240,Math.round(original.height*0.58))});
  const send=modal.getByRole('button',{name:'Send Request'});
  await expect.poll(()=>send.evaluate(el=>{
    const scroll=el.closest('.guest-modal-scroll');
    if(scroll) scroll.scrollTop=scroll.scrollHeight;
    const rect=el.getBoundingClientRect();
    const top=window.visualViewport?.offsetTop || 0;
    const height=window.visualViewport?.height || window.innerHeight;
    return rect.top>=top-2 && rect.bottom<=top+height+2;
  }), {timeout:20000}).toBe(true);
  await page.setViewportSize(original);
  if(process.env.GUESTCARE_MOBILE_SCREENSHOTS==='1') await page.screenshot({path:testInfo.outputPath('guest-request.png'),animations:'disabled'});
  await send.click();
  await expect(page.getByText(/Request sent \(/)).toBeVisible();
  await page.getByRole('navigation',{name:'Guest Navigation'}).getByRole('button',{name:'Messages',exact:true}).click();
  await expect(page.getByRole('heading',{name:'Message Front Desk'})).toBeVisible();
  const draft=page.getByRole('textbox',{name:'Write a message'});
  await expect(draft).toBeEnabled();
  expect(await draft.evaluate(e=>parseFloat(getComputedStyle(e).fontSize))).toBeGreaterThanOrEqual(16);
  await draft.fill('Mobile QA chat');
  await page.setViewportSize({width:original.width,height:Math.max(240,Math.round(original.height*0.58))});
  const chatSend=page.getByRole('button',{name:'Send',exact:true});
  await expect.poll(()=>chatSend.evaluate(el=>{
    const scroll=el.closest('.guest-chat-screen');
    if(scroll) scroll.scrollTop=scroll.scrollHeight;
    const rect=el.getBoundingClientRect();
    const top=window.visualViewport?.offsetTop || 0;
    const height=window.visualViewport?.height || window.innerHeight;
    return rect.top>=top-2 && rect.bottom<=top+height+2;
  }), {timeout:20000}).toBe(true);
  await chatSend.click();
  await expect(page.getByText('Mobile QA chat',{exact:true})).toBeVisible();
  await page.setViewportSize(original);
  await draft.blur();
  await expect(page.getByRole('navigation',{name:'Guest Navigation'}).getByRole('button',{name:'Messages'})).toHaveAttribute('aria-current','page');
  await assertNoOverflow(page);
  if(process.env.GUESTCARE_MOBILE_SCREENSHOTS==='1') await page.screenshot({path:testInfo.outputPath('guest-messages.png'),animations:'disabled'});
  await page.reload();
  await expect(page.getByText('Mobile QA chat',{exact:true})).toBeVisible();
});

test('guest messages keep composer above navigation and accessible at keyboard height', async ({page}, testInfo) => {
  await page.goto('/portal?unit=1A');
  await page.getByRole('navigation', {name:'Guest Navigation'}).getByRole('button', {name:'Messages', exact:true}).click();
  const input = page.getByRole('textbox', {name:'Write a message'});
  const send = page.getByRole('button', {name:'Send', exact:true});
  await expect(input).toBeEnabled();
  const fits = () => page.evaluate(() => {
    const field = document.querySelector('.guest-chat-composer textarea')!.getBoundingClientRect();
    const button = document.querySelector('.guest-chat-composer button[type="submit"]')!.getBoundingClientRect();
    const nav = document.querySelector<HTMLElement>('.guest-mobile-dock')!;
    const visibleTop = window.visualViewport?.offsetTop ?? 0;
    const visibleBottom = visibleTop + (window.visualViewport?.height ?? window.innerHeight);
    const limit = Math.min(visibleBottom, nav.getClientRects().length ? nav.getBoundingClientRect().top : visibleBottom);
    return Math.min(field.top, button.top) >= visibleTop - 1 &&
      Math.max(field.bottom, button.bottom) <= limit + 1;
  });
  await expect.poll(fits, {timeout:20000}).toBe(true);
  await assertNoOverflow(page);
  if(process.env.GUESTCARE_MOBILE_SCREENSHOTS==='1') await page.screenshot({path:testInfo.outputPath('guest-messages-fixed.png'),animations:'disabled'});
  const original = page.viewportSize()!;
  await input.fill('Mobile chat layout QA — demo only');
  await page.setViewportSize({width:original.width,height:Math.max(300,Math.round(original.height*0.5))});
  await expect.poll(fits, {timeout:20000}).toBe(true);
  if(process.env.GUESTCARE_MOBILE_SCREENSHOTS==='1') await page.screenshot({path:testInfo.outputPath('guest-keyboard-fixed.png'),animations:'disabled'});
  await send.click();
  await expect(page.getByText('Mobile chat layout QA — demo only',{exact:true})).toBeVisible();
  await page.setViewportSize(original);
  await input.blur();
  await expect.poll(fits, {timeout:20000}).toBe(true);
  await page.reload();
  await expect(page.getByText('Mobile chat layout QA — demo only',{exact:true})).toBeVisible();
  await assertNoOverflow(page);
});
