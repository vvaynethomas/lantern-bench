/* Shared public client for the Laboratory and Menagerie. No API credentials or generation recipes. */
'use strict';
(function(){
  const API='https://oimzhjhvqypqeedghpiv.supabase.co/functions/v1/menagerie-exchange';
  const GALLERY='https://vvaynethomas.github.io/lantern-bench/';
  const LAB='https://surrealism-playground-preview.vercel.app/';
  const onGallery=location.origin===new URL(GALLERY).origin;
  const el=(tag,attrs,...children)=>{const n=document.createElement(tag);for(const [k,v] of Object.entries(attrs||{})){if(k==='text')n.textContent=v;else if(k==='class')n.className=v;else if(k.startsWith('on'))n.addEventListener(k.slice(2),v);else if(v!=null)n.setAttribute(k,v);}for(const c of children)if(c!=null)n.append(typeof c==='string'?document.createTextNode(c):c);return n;};
  const button=(label,fn)=>el('button',{type:'button',text:label,onclick:fn});
  let visitor;try {visitor=localStorage.getItem('menagerie-visitor-v1');if(!visitor){visitor=crypto.randomUUID();localStorage.setItem('menagerie-visitor-v1',visitor);}}catch{visitor=crypto.randomUUID();}
  async function exchange(action, data={}){
    const response=await fetch(API,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action,visitor,...data}),signal:AbortSignal.timeout(12000),keepalive:action==='launch'});
    const out=await response.json();if(!response.ok||out.error)throw Error(out.error||'Exchange unavailable');return out;
  }
  let modal;
  function show(title,...children){
    if(modal?.open)modal.close();
    const dialog=el('dialog',{class:'menagerie-exchange','aria-label':title},
      el('div',{class:'mx-head'},el('h2',{text:title}),button('Close',()=>modal.close())),
      ...children);
    dialog.addEventListener('close',()=>dialog.remove(),{once:true});document.body.append(dialog);modal=dialog;dialog.showModal();return dialog;
  }
  function reportError(status,e){status.textContent=e?.message||'The exchange is unavailable. Your private work has not been changed.';}
  function savedReceipt(value){try{localStorage.setItem('menagerie-last-receipt',value);}catch{}}
  function lastReceipt(){try{return localStorage.getItem('menagerie-last-receipt')||'';}catch{return '';}}
  function statusPane(){
    const id=el('input',{type:'text',placeholder:'Receipt UUID',value:lastReceipt(),'aria-label':'Receipt UUID',autocomplete:'off'});
    const result=el('p',{role:'status',class:'mx-status'});
    return el('details',{},el('summary',{text:'Trace a submission'}),el('label',{text:'Receipt'},id),button('Trace',async()=>{try{const r=await exchange('status',{receipt:id.value.trim()});result.textContent=r.title+' — '+r.state+(r.kind==='material'?' (creative material)':'');if(r.result_url&&/^https:\/\//.test(r.result_url))result.append(el('a',{href:r.result_url,target:'_blank',rel:'noopener noreferrer',text:' Open result'}));}catch(e){reportError(result,e);}}),result);
  }
  function submit(prefill={}){
    const kind=el('select',{'aria-label':'Destination'},el('option',{value:'seed',text:'Seed for realization'}),el('option',{value:'spec',text:'Specification for realization'}),el('option',{value:'material',text:'Material for other makers'}));
    if(prefill.kind)kind.value=prefill.kind;
    const title=el('input',{type:'text',maxlength:'160',value:String(prefill.title||''),placeholder:'Name it (even badly)'});
    const body=el('textarea',{rows:'6',maxlength:'4000',placeholder:'A seed, proposition, strange mechanism, fragment…'},String(prefill.body||''));
    const consent=el('input',{type:'checkbox'}), status=el('p',{role:'status',class:'mx-status'});
    let retry=crypto.randomUUID(), lastPayload='';
    const detail=el('p',{class:'mx-note'});
    const inform=()=>{detail.textContent=kind.value==='material'?'This text becomes publicly reusable creative material immediately. Do not include private recipes or anything you do not have permission to share.':'This sends a seed or specification for consideration. A receipt confirms intake, not approval, generation, or publication. No fee or automatic compute purchase.';};
    kind.addEventListener('change',()=>{consent.checked=false;inform();});inform();
    const send=button('Leave it here',async()=>{
      if(!consent.checked){status.textContent='Confirm what you intend to share first.';return;}
      if(!title.value.trim()||!body.value.trim()){status.textContent='Give it a name and some material.';return;}
      if(title.value.trim().length>160||body.value.trim().length>4000){status.textContent='The shared intake accepts a 160-character title and 4000-character excerpt. Edit the selection; your private original is unchanged.';return;}
      const payload={kind:kind.value,title:title.value.trim(),body:body.value.trim(),specimen:prefill.specimen||null,consent:true};
      const current=JSON.stringify(payload);if(lastPayload&&lastPayload!==current)retry=crypto.randomUUID();lastPayload=current;
      send.disabled=true;status.textContent='Sending…';
      try{const r=await exchange('submit',{...payload,retry});savedReceipt(r.receipt);status.replaceChildren(el('strong',{text:r.state==='published'?'Published as creative material.':'Received — awaiting review.'}),el('p',{text:'Receipt: '+r.receipt}),button('Copy receipt',async()=>{try{await navigator.clipboard.writeText(r.receipt);}catch{}}));send.textContent='Received';consent.checked=false;}
      catch(e){reportError(status,e);}finally{send.disabled=false;}
    });
    if(body.value.length>4000||title.value.length>160)status.textContent='Select an excerpt (up to 4000 characters) and a title up to 160; the original remains on your device.';
    show('Leave something in the Menagerie',el('label',{text:'Destination'},kind),el('label',{text:'Name'},title),el('label',{text:'Material'},body),detail,el('label',{class:'mx-check'},consent,'I choose to share this content for the selected purpose.'),send,status,statusPane());
  }
  function galleryLink(id){return GALLERY+'?specimen='+encodeURIComponent(id);}
  async function guestbook(id,title=''){
    if(!onGallery){location.href=galleryLink(id);return;}
    const status=el('p',{role:'status',class:'mx-status'}),list=el('div',{class:'mx-comments'});
    const input=el('textarea',{rows:'3',maxlength:'1200',placeholder:'Leave a marginal note…','aria-label':'Comment'});
    const reuse=el('input',{type:'checkbox'});
    let retry=crypto.randomUUID(),lastText='';
    let direction=0;const cast=async(v)=>{up.disabled=down.disabled=true;try{await exchange('vote',{specimen:id,body:direction===v?'clear':v===1?'up':'down'});await refresh();}catch(e){reportError(status,e);}finally{up.disabled=down.disabled=false;}};const up=button('↑ Upvote',()=>cast(1)),down=button('↓ Downvote',()=>cast(-1)),score=el('span',{role:'status'});
    const refresh=async()=>{
      const data=await exchange('read',{specimen:id});direction=data.direction??(data.voted?1:0);up.textContent='↑ Upvote · '+(data.upvotes??data.votes);down.textContent='↓ Downvote · '+(data.downvotes??0);up.setAttribute('aria-pressed',String(direction===1));down.setAttribute('aria-pressed',String(direction===-1));score.textContent=' Score '+data.votes;
      list.replaceChildren(...(data.comments.length?data.comments.map(c=>el('article',{},
        el('p',{text:c.body}),el('small',{text:new Date(c.created_at).toLocaleDateString()+(c.reuse?' · offered for reuse':'')}),
        button('Report',async()=>{try{await exchange('flag',{specimen:id,receipt:c.id});status.textContent='Report recorded.';}catch(e){reportError(status,e);}}))):[el('p',{text:'No marginalia yet.'})]));
    };
    const send=button('Post marginalia',async()=>{const text=input.value.trim();if(!text)return;if(lastText&&lastText!==text+'|'+reuse.checked)retry=crypto.randomUUID();lastText=text+'|'+reuse.checked;send.disabled=true;
      try{await exchange('comment',{specimen:id,body:text,reuse:reuse.checked,retry});input.value='';reuse.checked=false;retry=crypto.randomUUID();lastText='';status.textContent='Comment recorded.';await refresh();}catch(e){reportError(status,e);}finally{send.disabled=false;}});
    show(title||'Guestbook',el('p',{class:'mx-note',text:'Votes are counted per browser identity; click again to clear or switch your vote. Public comments are plain text. Offer a comment for creative reuse only if you choose.'}),el('div',{class:'mx-votes'},up,down,score),list,input,el('label',{class:'mx-check'},reuse,'Offer this as material for future makers'),send,status,button('Refresh',()=>refresh().catch(e=>reportError(status,e))),button('Make something with this',()=>location.href=LAB+'?specimen='+encodeURIComponent(id)));
    try{await refresh();}catch(e){reportError(status,e);}
  }
  let material;
  async function index(){if(!material){const res=await fetch(GALLERY+'gallery/material.json',{cache:'no-cache'});if(!res.ok)throw Error('Material index unavailable');const data=await res.json();material=data.items;}return material;}
  async function chooseGuestbook(){
    const status=el('p',{role:'status',class:'mx-status',text:'Opening the index…'});show('Guestbooks',status);
    try{const items=await index();const select=el('select',{'aria-label':'Published specimen'},...items.map(s=>el('option',{value:s.id,text:s.title+' — '+s.id})));const target=modal;status.replaceWith(el('label',{text:'Choose any published creation'},select),button('Open guestbook',()=>{const item=items.find(s=>s.id===select.value);if(item)guestbook(item.id,item.title);}));
    }catch(e){reportError(status,e);}
  }
  async function attachGallery(){
    if(!onGallery)return;
    const byURL=new Map();
    try{for(const item of await index())byURL.set(item.source,item);}catch{}
    for(const a of document.querySelectorAll('a.game')){
      const url=a.href, item=byURL.get(url);
      if(!item)continue;
      const wrap=el('div',{class:'mx-game'});a.replaceWith(wrap);wrap.append(a,button('Votes & comments',()=>guestbook(item.id,item.title)));a.addEventListener('click',()=>exchange('launch',{specimen:item.id}).catch(()=>{}));
    }
    const id=new URL(location.href).searchParams.get('specimen');
    if(id){const item=material?.find(x=>x.id===id);if(item)guestbook(id,item.title);}
    document.querySelectorAll('[data-menagerie-submit]').forEach(menu=>menu.addEventListener('click',()=>submit()));
    document.querySelectorAll('[data-menagerie-guestbook]').forEach(menu=>menu.addEventListener('click',()=>chooseGuestbook()));
  }
  window.MenagerieExchange={submit,guestbook,metrics:()=>exchange('metrics'),launch:id=>exchange('launch',{specimen:id}),materials:async()=>{const x=await exchange('material');return x.items;},galleryLink};
  document.querySelectorAll('[data-menagerie-new]').forEach(n=>n.addEventListener('click',()=>submit()));
  attachGallery();
})();
