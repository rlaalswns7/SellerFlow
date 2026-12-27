import assert from "node:assert/strict";

export async function checkPet(browser,origin){
 for(const currentRole of ["관리자","조회 전용"]){
  const admin=currentRole==="관리자";
  const page=await browser.newPage({serviceWorkers:'block',viewport:{width:390,height:844},isMobile:true,hasTouch:true,reducedMotion:"reduce"});
  page.setDefaultTimeout(20000);
  const errors=[],dialogs=[],unexpected=[];
  page.on("pageerror",e=>errors.push(e.message));
  page.on("dialog",async d=>{dialogs.push(d.message());await d.dismiss();});
  const state={version:7,orders:[],invoices:[],purchaseBatches:[],purchaseDispatches:[],inquiries:[],returnCases:[],
    products:[{id:1,name:"가상 배",option:"2kg",supplier:"가상 농장",price:20000,cost:12000,active:true}],
    suppliers:[{id:2,name:"가상 농장",active:true,dispatchEnabled:true,dispatchRecipientId:"mock"}],
    settings:{currentRole,commerceApprovals:{suppliers:[JSON.stringify([2,"가상 농장","old-private"])]},systemMode:"테스트",theme:admin?"light":"dark",serverDailyCostLimit:30000}};
  let revision=1;
  await page.route("**/*",async route=>{
    const request=route.request(),url=new URL(request.url());
    if(url.origin!==origin){unexpected.push(url.hostname);return route.abort();}
    if(!url.pathname.startsWith("/api/"))return route.continue();
    const action=url.searchParams.get("action");
    let data={ok:true,exists:false};
    if(action==="health")data={ok:true,runtimeEnabled:true,liveEnabled:false};
    else if(action==="status")data={ok:true,exists:true,revision,jobs:[],summary:{}};
    else if(action==="state" && request.method()==="GET")data={ok:true,exists:true,state,revision};
    else if(action==="state"){
      const next=request.postDataJSON().data.settings;
      if(next.commerceApprovalRequired || next.commerceApprovals?.dailyCap || next.commerceApprovals?.products?.length ||
         JSON.stringify(next.commerceApprovals?.suppliers)!==JSON.stringify(state.settings.commerceApprovals.suppliers))unexpected.push("approval");
      data={ok:true,revision:++revision};
    }else if(request.method()!=="GET")unexpected.push(action);
    return route.fulfill({json:data});
  });
  try{
    await page.goto(origin);
    const trigger=page.locator(".petTrigger"),panel=page.locator(".petPanel");
    await trigger.waitFor();
    await trigger.focus();
    const start=await trigger.boundingBox();
    await trigger.press("ArrowLeft");
    await page.waitForFunction(x=>document.querySelector(".petTrigger").getBoundingClientRect().left<x-10,start.x);
    const moved=await trigger.boundingBox();
    await page.mouse.move(moved.x+18,moved.y+18);
    await page.mouse.down();
    await page.mouse.move(90,110,{steps:5});
    await trigger.evaluate(el=>el.dispatchEvent(new PointerEvent("pointercancel",{pointerId:1,bubbles:true})));
    await page.mouse.up();
    assert.deepEqual(await trigger.boundingBox(),moved);
    await trigger.press("Enter");
    await page.waitForSelector(".petPanelHead button:focus");
    assert.equal(await panel.evaluate(el=>getComputedStyle(el).animationName),"none");
    assert.equal(await trigger.getAttribute("aria-expanded"),"true");
    await page.keyboard.press("Escape");
    assert.ok(await trigger.evaluate(el=>document.activeElement===el));
    await trigger.tap();
    await panel.waitFor();
    const approval=panel.getByRole("button",{name:/승인 검토/});
    if(admin){
      await panel.getByText(/발주 수신처 변경/).first().waitFor();
      assert.ok(!(await panel.innerText()).includes("old-private"));
      await approval.tap();
      await page.waitForSelector("#core-approvals[open] > summary:focus");
      assert.equal(await page.locator(".petBubble").count(),0);
      assert.equal(dialogs.length,0);
      const section=page.locator("#core-approvals");
      await section.getByRole("button",{name:/준비된 공급처/}).click();
      await section.getByRole("button",{name:/일일 .*승인/}).click();
      assert.equal(dialogs.length,2);
      assert.match(dialogs[0],/발주 수신처 변경/);
      assert.ok(!dialogs[0].includes("old-private"));
      await section.locator("details > summary").click();
      const box=section.locator('details input').first();
      await box.click();
      assert.equal(dialogs.length,3);
      assert.equal(await box.isChecked(),false);
      assert.equal(await section.locator('input:checked').count(),0);
    }else{
      assert.equal(await approval.count(),0);
      assert.ok(!(await panel.innerText()).includes("발주 수신처 변경"));
      assert.equal(await page.locator("#core-approvals,#core-ai-panel").count(),0);
    }
    assert.deepEqual(errors,[]);
    assert.deepEqual(unexpected,[]);
    console.log("PASS pet keyboard, cancelled drag, approval review",currentRole);
  }finally{await page.close();}
 }
}
