// Run alongside the other Playwright tests against a running frontend.
const { chromium } = require('playwright-core');
const assert = require('node:assert/strict');
const { test } = require('node:test');
test('reports keep the latest branch data, errors and loading state', async () => {
const b = await chromium.launch({executablePath:process.env.CHROME_PATH});
try{
const p=await b.newPage()
p.on('pageerror',e=>console.log(e.message))
await p.addInitScript(()=>sessionStorage.setItem('retail_jwt_token','fixture'))
const names=['','Quận 1','Cầu Giấy'], held=[[],[],[]]
let slow=false
await p.route('**/api/v1/**',async r=>{
 const u=new URL(r.request().url()),path=u.pathname.slice(8),i=Number(u.searchParams.get('branch_id')),base={branch_id:i,branch_name:names[i],report_date:'2026-12-31'}
 let json={items:[],total:0,page:1,page_size:100}
 if(path==='auth/me')json={user_id:1,roles:['ADMIN'],branch_ids:[],is_active:true,username:'admin',full_name:'Admin',email:'admin@example.com'}
 if(path==='branches')json={...json,total:2,items:[1,2].map(j=>({branch_id:j,branch_code:'B'+j,branch_name:names[j],address:'Test',is_active:true}))}
 if(path.startsWith('reports/')){
 json=i?[{...base,net_revenue:String(i*110000),refunds_paid:'0',total_orders:i,average_order_value:'110000',product_id:i,product_name:'Product'+i,units_sold:3*i,variant_id:i,sku:'SKU'+i,on_hand_qty:10*i,reserved_qty:0,available_qty:10*i,stock_status:'IN_STOCK'}]:[]
 if(i===1||i===2&&slow){held[i].push({r,json,path});return}
 }
 await r.fulfill({json})
})
await p.goto((process.env.BASE_URL || 'http://127.0.0.1:3000') + '/reports',{timeout:65000,waitUntil:'networkidle'})
const sel=p.getByLabel('Lọc chi nhánh báo cáo'),wait=ms=>p.waitForTimeout(ms)
async function expectState(loading){
 await wait(500)
 assert.equal(await sel.inputValue(),'2')
 const body=await p.locator('body').innerText()
 assert.ok(!body.includes('OLD_ERROR'))
 assert.equal((body.match(/Đang tải/g)||[]).length,loading?4:0)
 const tables=await p.locator('table').allInnerTexts()
 assert.equal(tables.length,loading?0:4)
 for(const table of tables) assert.ok(table.includes('Cầu Giấy') && !table.includes('Quận 1'))
}
async function release(i,err=false){
 if(held[i].length!==4)throw Error('count '+held[i].length)
 await Promise.all(held[i].splice(0).map(({r,json})=>r.fulfill(err?{status:409,json:{success:false,error:{code:'STALE',message:'OLD_ERROR'}}}:{json})))
}
for(let mode of ['data','error','loading']){
 slow=mode==='loading'
 await sel.selectOption('1');await wait(450);assert.equal(held[1].length,4)
 await sel.selectOption('2');await expectState(slow)
 await release(1,mode==='error');await expectState(slow)
 if(slow){await release(2);await expectState(false)}
}
}finally{await b.close()}

});
