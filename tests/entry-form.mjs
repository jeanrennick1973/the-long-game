import {test} from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {runInNewContext} from "node:vm";
import {renderActivityForm} from "../src/activity.js";

const script = readFileSync(new URL("../static-icons/entry.js",import.meta.url),"utf8");
function tab() {
  const storage = new Map();
  const sessionStorage = {
    getItem:key=>storage.get(key),setItem:(key,value)=>storage.set(key,value),
    removeItem:key=>storage.delete(key)
  };
  return fetch=>{
    const target=()=>({addEventListener(name,fn){this[name]=fn;}});
    const input={...target(),value:"",setCustomValidity(){}};
    const key={value:renderActivityForm().match(/name="submission" value="([^"]+)"/)[1]};
    const button={},status={},logout=target();
    const form={...target(),elements:{activity:input,submission:key},setAttribute(){},querySelector:()=>button};
    const window={...target(),location:{replace(url){this.href=url;}}};
    const document={getElementById:id=>id==="entry-form"?form:status,querySelector:()=>logout};
    class FormData {
      constructor(f){this.text=f.elements.activity.value;this.key=f.elements.submission.value;}
    }
    runInNewContext(script,{window,document,crypto,sessionStorage,FormData,
      AbortController,fetch,setTimeout,clearTimeout});
    return {input,key,button,status,logout,window,submit:()=>form.submit({preventDefault(){}})};
  };
}

test("double tap, network failure, reload and successful retry keep one submission key",async()=>{
  const open=tab();
  let fail,calls=0;
  const first=open(()=>{calls++;return new Promise((resolve,reject)=>{fail=reject;});});
  first.input.value="A quiet evening.";
  first.input.input();
  const pending=first.submit();
  await first.submit();
  assert.equal(calls,1);
  assert.ok(first.button.disabled && first.input.readOnly);
  fail(new Error("offline"));
  await pending;
  assert.equal(first.button.disabled,false);
  assert.match(first.status.textContent,/Retry/);
  let body;
  const retry=open(async (_,options)=>{
    body=options.body;
    return Response.json({location:"/?submitted=pending&entry=27"});
  });
  assert.equal(retry.input.value,first.input.value);
  await retry.submit();
  assert.equal(body.key,first.key.value);
  assert.equal(retry.window.location.href,"/?submitted=pending&entry=27");
  assert.equal(open().input.value,"");
  first.window.pageshow({persisted:true});
  assert.equal(first.input.value,"");
});

test("changed text remains recoverable after a conflict, sign-out discards it",async()=>{
  const open=tab();
  const page=open(async()=>new Response(null,{status:409}));
  const original=page.key.value;
  page.input.value="Edited entry";
  await page.submit();
  assert.match(page.status.textContent,/separate entry/);
  assert.notEqual(page.key.value,original);
  assert.equal(open().input.value,"Edited entry");
  page.logout.submit();
  assert.equal(open().input.value,"");
});
