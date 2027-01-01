import assert from "node:assert/strict";
import { test, before, after } from "node:test";
import { launch, origin, button, link } from "./browser.mjs";
import { accessible, layout, ready, screenshot } from "./checks.mjs";
import { examples, receipts, storedReward } from "../../backend/shared/demo.ts";
import { explorer, short } from "../../backend/shared/program.ts";
import payout from "../../backend/packages/chain/deployments/bsc-v3-browser.json" with { type: "json" };
import demo from "../../backend/packages/chain/demo-v3.json" with { type: "json" };

let browser;
before(async()=>{ browser=await launch(); });
after(async()=>{ await browser?.close(); });
const endpoint = origin+"/api/demo/receipts", access = origin+"/api/demo/access";
const live = process.env.CB_VERIFY_LIVE === "1";

async function open(t, width=1280, mobile=false) {
  const ctx=await browser.newContext({viewport:{width,height:885},reducedMotion:"reduce",hasTouch:mobile,isMobile:mobile});
  const p=await ctx.newPage();
  const errors=[], calls=[];
  p.setDefaultTimeout(10000);
  p.on("pageerror",err=>errors.push(err.name));
  p.on("console",entry=>{ if(entry.type()==="error") errors.push(entry.text().slice(0,120)); });
  p.on("request",r=>{
    if(r.method()!=="GET" || r.url().startsWith(origin+"/api/")) calls.push([r.method(),r.url()]);
  });
  t.after(async()=>{
    await ctx.close();
    assert.deepEqual(errors,[]);
    assert.deepEqual(calls.filter(([verb,path])=>verb!=="GET" || ![endpoint,access].includes(path) && path!==origin+"/api/programs"),[]);
  });
  return p;
}

async function follow(page,target,expected) {
  const popup = page.context().waitForEvent("page");
  await target.click();
  const tab=await popup;
  await tab.waitForURL(expected,{waitUntil:"commit"});
  assert.equal(tab.url(),expected);
  await tab.close();
}
const stages=["1 Opening","2 Severity","3 Finalize","4 Low balance","5 Top-up","6 Payout"];
// Each row shows the value from the local test, then what an outsider sees at that step.
const E = "Encrypted";
const rows=[
  [["First deposit","50 cUSDCMock",E],["Critical reward","40 cUSDCMock",E],["Proof of funds","Confirmed","Confirmed"]],
  [["Severity","High",E],["Reward set aside","15 cUSDCMock",E],["Still available","35 cUSDCMock",E],["Reservation","Reserving","Reserving"]],
  [["Reward locked","15 cUSDCMock",E],["Signed result","Success","Success"],["Reservation","Reserved","Reserved"]],
  [["Reward due","40 cUSDCMock",E],["Still available","35 cUSDCMock",E],["Reservation","Needs funds","Needs funds"]],
  [["Available after top-up","45 cUSDCMock",E],["Reward locked","40 cUSDCMock",E],["Reservation","Reserved","Reserved"]],
  [["Received by researcher","40 cUSDCMock",E],["Available to customer","5 cUSDCMock",E],["Claim status","Paid","Paid"]],
];
const next=["Review a High report","Send the signed result","Review a Critical report","Add 10 cUSDCMock","Claim 40 cUSDCMock"];
const fields = {
  Public:["Paid","Private","Private","Private","Private","Private"],
  Customer:["Paid","Private","Inferred: High","Readable","8 cUSDCMock","2 cUSDCMock"],
  Triager:["Paid","Readable","Chosen: High","Private","Private","Private"],
  Researcher:["Paid","Readable","Private","Private","Private","2 cUSDCMock"],
};

test("home and demo fit both themes with no wallet or application data",async t=>{
  const page=await open(t);
  for (const [path,name] of [["/","overview"],["/demo","guide"],["/demo/playground","playground"]]) {
    await page.goto(origin+path);
    await ready(page);
    assert.equal(await page.locator("h1").count(),1);
    for (const theme of ["light","dark"]) {
      if(theme==="dark") await button(page,"Dark mode").click();
      for(const width of [1440,1280,1024,960,820,801,768,760,640,510,456,390,375,360,320]) {
        await page.setViewportSize({width,height:875});
        await layout(page);
        if([1280,390,320].includes(width)) {
          await accessible(page);
          await screenshot(page,name+"-"+theme+"-"+width);
        }
      }
    }
    await button(page,"Light mode").click();
  }
});

test("desktop navigation supports hover, keyboard and direct resource links",async t=>{
  const page=await open(t);
  await page.goto(origin);
  await ready(page);
  const header=page.getByRole("banner");
  const nav=header.getByRole("navigation",{name:"Main"});
  const projects=button(nav,"Customers");
  const researchers=button(nav,"Researchers");
  const resources=button(nav,"Resources");
  assert.ok(await link(header,"Browse programs").isVisible());
  assert.ok(await button(header,"Log in").isVisible());
  assert.equal(await button(header,"Connect wallet").count(),0);
  assert.equal(await link(page.locator("main"),"Browse programs").count(),0);
  assert.match(await page.locator("main").innerText(),/Zama FHE/);
  assert.ok(await link(page.locator("main"),"Try the guided demo").isVisible());
  await page.getByRole("heading",{name:"Why lock an encrypted reward?"}).waitFor();
  for (const question of ["Why not lock the maximum for every report?","Why FHE instead of a hash or a ZK proof?","Who controls the triager?"]) {
    await page.getByRole("heading",{name:question,level:3}).waitFor();
  }

  await researchers.hover();
  await link(nav,"My reports").hover();
  assert.equal(await researchers.getAttribute("aria-expanded"),"true");
  assert.doesNotMatch(await header.innerText(),/audit comp/i);
  await link(header,"Hushbug").hover();
  await link(nav,"My reports").waitFor({state:"hidden"});

  await resources.focus();
  await page.keyboard.press("Enter");
  await page.keyboard.press("Tab");
  assert.equal(await nav.locator("a:focus-visible").count(),1);
  await layout(page);
  await accessible(page);
  await page.keyboard.press("Escape");
  assert.equal(await resources.getAttribute("aria-expanded"),"false");
  assert.ok(await resources.evaluate(el=>el.matches(":focus-visible")));
  await resources.hover();
  await link(nav,"Privacy playground").hover();
  await screenshot(page,"desktop-resources",{fullPage:false});
  assert.ok(await link(nav,"Privacy playground").isVisible());
  await link(header,"Hushbug").hover();
  await link(nav,"Privacy playground").waitFor({state:"hidden"});
  await projects.click();
  await link(nav,"Workspace").waitFor();
  assert.doesNotMatch(await header.innerText(),/audit comp/i);
  await header.getByText("BSC Testnet",{exact:true}).click();
  await link(nav,"Workspace").waitFor({state:"hidden"});
  await projects.click();
  await link(nav,"Create program").click();
  await page.waitForURL(origin+"/programs/new");
  await page.getByRole("heading",{name:"Create program",exact:true}).waitFor();
  await projects.click();
  assert.equal(await link(nav,"Create program").getAttribute("aria-current"),"page");
  await resources.click();
  assert.equal(await projects.getAttribute("aria-expanded"),"false");
  assert.doesNotMatch(await header.innerText(),/audit comp/i);
  await link(nav,"Guided demo").click();
  await page.waitForURL(origin+"/demo");
  await resources.click();
  await link(nav,"Privacy playground").click();
  await page.waitForURL(origin+"/demo/playground");
  await resources.click();
  await link(nav,"Testnet receipts").click();
  await page.waitForURL(origin+"/demo#receipts");
  await page.locator("#receipts").waitFor();
  await page.waitForFunction(()=>document.querySelector("#receipts").getBoundingClientRect().top<innerHeight);
  const bar=await header.boundingBox();
  assert.equal(bar.y,0);
  assert.ok((await page.locator("#receipts").boundingBox()).y>=bar.height);
});

test("mobile visitors reach the catalog or start a program without opening a wallet",async t=>{
  const page=await open(t,320,true);
  const main=page.getByRole("main");
  await page.route(origin+"/api/programs",r=>r.fulfill({json:[]}));
  for(const [width,label,path] of [[320,"Browse programs","/programs"],[390,"Create program","/programs/new"]]) {
    await page.setViewportSize({width,height:760});
    await page.goto(origin);
    await ready(page);
    const target=link(main,label);
    const rect=await target.boundingBox();
    assert.ok(rect && rect.y>=0 && rect.y+rect.height<=760);
    await target.tap();
    await page.waitForURL(origin+path);
    assert.equal(await page.getByRole("dialog").count(),0);
  }
});

test("mobile accordion works at 320px and releases the dialog on desktop resize",async t=>{
  const page=await open(t,320,true);
  await page.goto(origin);
  await ready(page);
  await button(page,"Dark mode").tap();
  const menu=button(page,"Open navigation menu");
  const dialog=page.getByRole("dialog",{name:"Navigation"});
  assert.ok(await link(page.getByRole("main"),"Browse programs").isVisible());
  await menu.focus();
  await page.keyboard.press("Enter");
  await button(dialog,"Log in").focus();
  await page.keyboard.press("Enter");
  await dialog.waitFor({state:"hidden"});
  const choices=page.getByRole("dialog",{name:"Log in as"});
  await choices.waitFor();
  assert.equal(await choices.getByRole("link").count(),3);
  assert.equal(await button(choices,"Browser wallet").count(),0);
  assert.equal(await choices.getByText(/No browser wallet/).count(),0);
  await choices.getByRole("link",{name:/^Researcher/}).focus();
  await page.keyboard.press("Tab");
  assert.ok(await choices.getByRole("link",{name:/^Customer/}).evaluate(el=>el.matches(":focus-visible")));
  await page.keyboard.press("Escape");
  await page.locator(".wallet-btn:focus-visible").waitFor();
  await menu.tap();
  const resources=button(dialog,"Resources");
  assert.equal(await resources.getAttribute("aria-expanded"),"false");
  await resources.tap();
  assert.equal(await resources.getAttribute("aria-expanded"),"true");
  assert.equal(await link(dialog,"Browse programs").getAttribute("href"),"/programs");
  assert.doesNotMatch(await dialog.innerText(),/audit comp/i);
  await layout(page);
  await accessible(page);
  await screenshot(page,"mobile-resources",{fullPage:false});
  await link(dialog,"Privacy playground").tap();
  await page.waitForURL(origin+"/demo/playground");
  await dialog.waitFor({state:"hidden"});
  await page.setViewportSize({width:960,height:820});
  await menu.tap();
  await button(dialog,"Researchers").tap();
  await link(dialog,"Rewards").waitFor();
  await page.setViewportSize({width:961,height:820});
  await dialog.waitFor({state:"hidden"});
  await link(page.getByRole("banner"),"Browse programs").waitFor();
  await layout(page);
  await button(page.getByRole("navigation",{name:"Main"}),"Customers").tap();
  await link(page,"Workspace").waitFor();
});

test("the V3 playground shows what the contract picked and what each role can read", async t=>{
  const page = await open(t);
  await page.goto(origin+"/demo");
  await ready(page);
  await link(page,"Try the privacy playground").click();
  await page.waitForURL(origin+"/demo/playground");
  await ready(page);
  const view = page.locator("main dl dd"), note = page.locator("#trial-note");
  const record = await page.locator("#access table").textContent();
  assert.deepEqual(await page.locator("#access thead th").allTextContents(),["Private data",...Object.keys(fields)]);
  assert.equal(await page.locator("#access tbody td").count(),36);
  const severityRow = page.locator("#access tbody tr").filter({hasText:/^Severity/});
  assert.equal(await severityRow.getByText("Denied").count(),4);
  const summaryRow = page.locator("#access tbody tr").filter({hasText:/^Bug summary/});
  assert.deepEqual(await summaryRow.locator("td").allInnerTexts().then(cells=>cells.map(cell=>/Allowed/.test(cell))),[false,true,true,false]);
  const names = ["Low","Medium","High","Critical"];
  assert.equal(demo.cases.length,12);
  for (const {balance,severity,reward,status,available} of demo.cases) {
    const locked = status === 4, name = names[severity], amount = reward+" cUSDCMock";
    await button(page.getByRole("group",{name:"Available balance"}),String(balance)).click();
    await button(page.getByRole("group",{name:"Severity"}),name).click();
    assert.match(await note.innerText(),new RegExp(locked ? "^Reserved" : "^Needs funds"));
    assert.match(await note.innerText(),new RegExp(amount));
    assert.match(await note.innerText(),/Recorded V3 contract test/);
    for (const [role,values] of Object.entries({
      Public:["Private","Private","Private","Private"],
      Customer:["Private","Inferred: "+name,amount,available+" cUSDCMock"],
      Triager:["Readable","Chosen: "+name,"Private","Private"],
      Researcher:["Readable","Private",locked ? amount : "Private","Private"],
    })) {
      await button(page,role).click();
      assert.equal(await page.locator("main dl").getAttribute("aria-label"),role+" view");
      assert.deepEqual(await view.allTextContents(),[locked ? "Reserved" : "Needs funds",...values]);
    }
  }
  await button(page,"Public").click();
  await page.getByText(/reward is above the balance/).first().waitFor();
  await accessible(page);
  await screenshot(page,"playground-waiting");
  await button(page,"Dark mode").click();
  await page.setViewportSize({width:320,height:840});
  await button(page,"Customer").click();
  await layout(page);
  await accessible(page);
  assert.equal(await page.locator("#access table").textContent(),record);
  await link(page,"Guided demo").click();
  await page.waitForURL(origin+"/demo");
  await link(page,"Overview").click();
  await link(page,"Inspect decryption tests").click();
  await page.waitForURL(origin+"/demo/playground#access");
  await link(page,"Check testnet receipts").click();
  await page.waitForURL(origin+"/demo#receipts");
  await link(page,"Try the privacy playground").click();
  await page.waitForURL(origin+"/demo/playground");
  await page.route(origin+"/api/programs",route=>route.fulfill({json:[]}));
  await link(page.locator("main"),"Browse programs").click();
  await page.getByText("No matching programs",{exact:true}).waitFor();
});

test("replay tables stay inside their card and the home beetle leaves the screen at 320 pixels",async t=>{
  const page=await open(t,320,true);
  await page.goto(origin);
  await ready(page);
  const left=await page.locator("#privacy > svg").evaluate(el=>el.getBoundingClientRect().left);
  assert.ok(left<0,"the beetle starts at "+left);
  await page.goto(origin+"/demo");
  await ready(page);
  const outside=[];
  for(const [i,stage] of stages.entries()) {
    await button(page,stage).tap();
    const extra=await page.getByRole("table",{name:"Step "+(i+1)+" values"}).evaluate(table=>{
      const card=table.parentElement, right=card.getBoundingClientRect().right-parseFloat(getComputedStyle(card).paddingRight);
      return table.getBoundingClientRect().right-right;
    });
    if(extra>.5) outside.push(stage+" by "+extra);
  }
  assert.deepEqual(outside,[]);
});

for (const mobile of [false,true]) test((mobile?"mobile dark":"desktop light")+" role views and six replay steps",async t=>{
  const page=await open(t,mobile?390:1280,mobile);
  await page.goto(origin);
  await ready(page);
  if(mobile) await button(page,"Dark mode").click();
  const home=await page.locator("main").textContent();
  assert.doesNotMatch(home,/Start guided demo/i);
  assert.doesNotMatch(home,/No wallet needed for the demo/i);
  assert.match(home,/A script clicked through this web app/);
  assert.match(home,/its first deposit can be guessed/);
  const act=async target=>mobile ? target.tap() : target.click();
  for(const role of ["Customer","Triager","Researcher","Public"]) {
    await act(button(page,role));
    assert.equal(await button(page,role).getAttribute("aria-pressed"),"true");
    assert.equal(await page.locator("#privacy dl").getAttribute("aria-label"),role+" access");
    assert.deepEqual(await page.locator("#privacy dd").allTextContents(),fields[role]);
    await layout(page);
    if(role==="Customer") await screenshot(page,"customer-"+(mobile?"mobile":"desktop"));
  }
  // Changing the report must not change anything the public can read.
  await act(button(page,"Second report"));
  assert.deepEqual(await page.locator("#privacy dd").allTextContents(),fields.Public);
  await act(button(page,"Customer"));
  assert.deepEqual(await page.locator("#privacy dd").allTextContents(),
    ["Paid","Private","Inferred: Medium","Readable","7 cUSDCMock","1 cUSDCMock"]);
  // Reduced motion skips the animation, so no bar may stay on top of an open value.
  const covered=await page.locator("#privacy dd > span:not(.hush)").evaluateAll(list=>
    list.some(el=>!getComputedStyle(el,"::after").scale.startsWith("0")));
  assert.equal(covered,false);
  if(mobile) await button(page,"Open navigation menu").tap();
  const nav=page.getByRole("navigation",{name:mobile?"Mobile":"Main"});
  await act(button(nav,"Resources"));
  await act(link(nav,"Guided demo"));
  await page.waitForURL(origin+"/demo");
  await ready(page);
  for(let i=0;i<stages.length;i++) {
    assert.equal(await button(page,stages[i]).getAttribute("aria-current"),"step");
    const table=page.getByRole("table",{name:"Step "+(i+1)+" values"});
    assert.deepEqual(await table.locator("thead th").allTextContents(),["Data","Test value","Public view"]);
    assert.deepEqual(await table.locator("tbody tr").evaluateAll(list=>list.map(row=>
      [...row.children].map(cell=>cell.textContent.trim()))),rows[i]);
    if(i===1) await page.getByText(/attackers would also learn that a High bug is still open/).waitFor();
    if(i===2) await page.getByText(/No funds move in this transaction/).waitFor();
    if(i===3) {
      await screenshot(page,"waiting-"+(mobile?"mobile":"desktop"));
      await accessible(page);
    }
    await layout(page);
    if(next[i]) await act(button(page,next[i]));
  }
  await act(button(page,"Back"));
  assert.equal(await button(page,stages[4]).getAttribute("aria-current"),"step");
  for (const stage of stages) {
    await act(button(page,stage));
    assert.equal(await button(page,stage).getAttribute("aria-current"),"step");
  }
  await act(button(page,"Restart"));
  assert.equal(await button(page,stages[0]).getAttribute("aria-current"),"step");
  await act(button(page,stages[5]));
  await act(link(page,"View testnet receipts"));
  await page.waitForURL(origin+"/demo#receipts");
  await act(link(page,"Compare role access"));
  await page.waitForURL(origin+"/#privacy");
  await button(page,"Customer").waitFor();
  await act(link(page,"Check testnet receipts"));
  await page.waitForURL(origin+"/demo#receipts");
  await link(page,"Overview").click();
  await page.waitForURL(origin+"/");
  await ready(page);
  if(mobile) {
    await button(page,"Open navigation menu").tap();
    await page.getByRole("dialog").waitFor();
    await page.keyboard.press("Escape");
  }
  await act(button(page,"Log in"));
  const choices=page.getByRole("dialog",{name:"Log in as"});
  await choices.waitFor();
  assert.equal(await choices.getByText(/No browser wallet/).count(),0);
  assert.equal(await button(choices,"Browser wallet").count(),0);
  await act(choices.getByRole("link",{name:/^Researcher/}));
  await page.waitForURL(origin+"/login/researcher");
  await page.getByRole("main").getByText(/No browser wallet/).waitFor();
  assert.equal(await page.getByRole("dialog").count(),0);
});

test("keyboard focus, anchor navigation, program catalog and BscScan destinations",async t=>{
  const page=await open(t);
  await page.context().route(explorer+"/**",route=>route.fulfill({contentType:"text/plain",body:"BscScan destination"}));
  await page.goto(origin);
  await ready(page);
  await page.keyboard.press("Tab");
  assert.ok(await link(page,"Skip to content").evaluate(el=>el.matches(":focus-visible")));
  await page.keyboard.press("Enter");
  await page.keyboard.press("Tab");
  const firstAction=page.locator("main a[href]:visible, main button:enabled:visible").first();
  assert.ok(await firstAction.evaluate(el=>el.matches(":focus-visible")));
  const paid=payout.transactions.finalizeClaim;
  await follow(page,link(page,short(paid)+" · Open Browser V3 payout on BscScan"),explorer+"/tx/"+paid);
  const nav=page.getByRole("navigation",{name:"Main"});
  await button(nav,"Resources").focus();
  await page.keyboard.press("Enter");
  await page.keyboard.press("Tab");
  assert.ok(await link(nav,"Guided demo").evaluate(el=>el.matches(":focus-visible")));
  await page.keyboard.press("Enter");
  await page.waitForURL(origin+"/demo");
  await button(page,stages[0]).focus();
  await page.keyboard.press("Enter");
  await page.locator("main h2:focus").waitFor();
  await page.keyboard.press("Tab");
  await page.keyboard.press("Enter");
  await page.getByText("Reward set aside",{exact:true}).waitFor();
  await link(page,"Skip to receipts").click();
  await page.waitForURL(origin+"/demo#receipts");
  for(const group of examples) {
    await page.getByText(group.about,{exact:true}).waitFor();
    await follow(page,link(page,short(group.address)+" · Open "+group.title+" escrow on BscScan"),explorer+"/address/"+group.address);
    for(const proof of group.receipts) {
      const list=page.getByRole("list",{name:group.title+" BscScan transactions"});
      await follow(page,list.getByRole("link",{name:new RegExp("^"+proof.label)}),explorer+"/tx/"+proof.hash);
    }
  }
  await page.route(origin+"/api/programs",r=>r.fulfill({json:[]}));
  for(const path of ["/demo","/"]) {
    await page.goto(origin+path);
    await ready(page);
    await link(path==="/" ? page.getByRole("banner") : page.locator("main"),"Browse programs").click();
    await page.waitForURL(origin+"/programs");
    await page.getByText("No matching programs",{exact:true}).waitFor();
  }
});

test("anyone can check who may decrypt a real encrypted reward", async t=>{
  const page=await open(t,320,true);
  const replies=[
    {json:{block:"200",states:["verified"]}},
    {json:{block:"200",states:["verified","verified","mismatch","verified"]}},
    {json:{block:"201",states:Array(4).fill("verified")}},
  ];
  let reads=0;
  await page.route(access,route=>route.fulfill(replies[reads++]));
  await page.goto(origin+"/demo");
  await ready(page);
  const section=page.getByRole("region",{name:"An encrypted reward on chain"});
  assert.equal(reads,0);
  await section.getByText(storedReward.handle,{exact:true}).waitFor();
  assert.deepEqual(await section.getByRole("listitem").allTextContents(),
    ["CustomerCan decrypt","ResearcherCan decrypt","TriagerCan’t decrypt","PublicCan’t decrypt"]);
  await button(section,"Check permissions").tap();
  await section.getByText(/Could not read BSC Testnet/).waitFor();
  await button(section,"Retry check").tap();
  await section.getByText(/doesn’t match the record/).waitFor();
  await section.getByText("Doesn’t match",{exact:true}).waitFor();
  await button(section,"Retry check").tap();
  await section.getByText("All four permissions match at block 201.",{exact:true}).waitFor();
  assert.equal(reads,3);
  await layout(page);
  await accessible(page);
  await screenshot(page,"stored-reward-mobile");
});

test("live check is optional and can recover from missing and conflicting receipts", async t=>{
  const page=await open(t,320,true);
  let replies=0;
  const values=receipts.map((r,i)=>({hash:r.hash,state:"verified",block:String(i+110)}));
  await page.route(endpoint,async route=>{
    replies++;
    const result=structuredClone(values);
    if(replies===1) result.pop();
    if(replies===2) {result[0].state="unavailable";result[3].state="mismatch";}
    if(replies===3) result[1].state="unavailable";
    return route.fulfill({json:result});
  });
  await page.goto(origin+"/demo#receipts");
  await ready(page);
  assert.equal(replies,0);
  await button(page,"Verify receipts").tap();
  await page.getByText(/Could not verify the receipts/).waitFor();
  for (const missing of [2,1,0]) {
    await button(page,"Retry verification").tap();
    await page.getByText(new RegExp("^"+(receipts.length-missing)+" of "+receipts.length+" receipts verified")).waitFor();
    await layout(page);
  }
  await accessible(page);
  await button(page,"Verify again").tap();
  await page.getByText(receipts.length+" of "+receipts.length+" receipts verified.",{exact:true}).waitFor();
  assert.equal(replies,5);
});

test("live public BSC receipt check from a fresh browser", {skip:!live}, async t=>{
  const page=await open(t);
  await page.goto(origin+"/demo");
  await ready(page);
  await button(page,"Verify receipts").click();
  await page.getByText(receipts.length+" of "+receipts.length+" receipts verified.",{exact:true}).waitFor({timeout:70000});
  await accessible(page);
  await layout(page);
  await screenshot(page,"live-verified");
});
