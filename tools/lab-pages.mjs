// Everyday pages for a try of FreeDive: mail, a form, a shop, settings and notes. Each one
// notes what was clicked and typed, so the try can compare that with what it asked for.
const css = `
* { box-sizing: border-box }
body { margin: 0; font: 15px/1.4 'Segoe UI', Ubuntu, 'Helvetica Neue', Arial, sans-serif; color: #1f2328; background: #fff }
header { display: flex; align-items: center; gap: 16px; padding: 10px 16px; border-bottom: 1px solid #d8dee4; background: #f6f8fa }
header b { font-size: 17px }
button { font: inherit; padding: 6px 14px; border: 1px solid #c4ccd4; border-radius: 6px; background: #f6f8fa; color: inherit }
button.main { background: #1a56db; border-color: #1a56db; color: #fff }
input, textarea, select { font: inherit; padding: 6px 8px; border: 1px solid #b3bcc6; border-radius: 6px; background: #fff; color: inherit }
input[type=checkbox], input[type=radio] { width: 16px; height: 16px; vertical-align: -3px; margin: 0 8px 0 0 }
nav { width: 170px; padding: 12px; border-right: 1px solid #d8dee4; display: flex; flex-direction: column; gap: 4px }
nav a { padding: 6px 10px; border-radius: 6px }
.body { display: flex; height: 400px }
main { flex: 1; padding: 12px 16px; min-width: 0 }
.row { display: flex; gap: 14px; padding: 9px 8px; border-bottom: 1px solid #e6eaee }
.row b { width: 120px } .row span { flex: 1 } .row time { color: #656d76 }
label.field { display: flex; align-items: center; gap: 10px; margin-bottom: 9px } label.field > i { width: 120px; font-style: normal }
label.field input, label.field textarea { flex: 1 }
.bar { display: flex; gap: 10px; margin-top: 10px }
.tiles { display: flex; gap: 14px } .tile { width: 190px; border: 1px solid #d8dee4; border-radius: 8px; padding: 10px }
.tile div { height: 80px; border-radius: 6px; margin-bottom: 8px }
.tabs { display: flex; gap: 4px; border-bottom: 1px solid #d8dee4; padding: 0 16px } .tabs a { padding: 9px 14px }
.tabs a.on { border-bottom: 2px solid #1a56db; font-weight: 600 }
.dialog { position: fixed; left: 50%; top: 110px; transform: translateX(-50%); width: 380px; padding: 18px; background: #fff;
  border: 1px solid #c4ccd4; border-radius: 10px; box-shadow: 0 12px 40px #0004 }
[hidden] { display: none !important }`

const common = `
const $ = (id) => document.getElementById(id)
const show = (...ids) => ids.forEach((id) => ($(id).hidden = false))
const hide = (...ids) => ids.forEach((id) => ($(id).hidden = true))
window.did = []
window.log = []
const note = (what) => window.did.push(what)
for (const kind of ['mousedown', 'click', 'input', 'keydown', 'focus'])
  addEventListener(kind, (e) => window.log.push({ kind, at: Date.now(), id: e.target?.closest?.('[id]')?.id ?? '', value: e.target?.value, key: e.key }), true)
addEventListener('mousemove', (e) => (window.offset = { x: e.screenX - e.clientX, y: e.screenY - e.clientY }), true)
for (const one of document.querySelectorAll('button[id], a[id], .row[id]')) one.addEventListener('click', () => note(one.id))
`
const page = (title, body, script = '') =>
  `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${title}</title><style>${css}</style></head>` +
  `<body>${body}<script>${common}${script}</script></body></html>`

const field = (id, name, more = '') => `<label class="field"><i>${name}</i><input id="${id}" autocomplete="off" ${more}></label>`

export const pages = {
  mail: page(
    'Postbox',
    `<header><b>Postbox</b><input id="search" placeholder="Search mail" size="30"></header>
    <div class="body">
      <nav><button id="new" class="main">New mail</button><a id="inbox">Inbox</a><a id="flagged">Flagged</a>
        <a id="drafts">Drafts</a><a id="sent">Sent</a></nav>
      <main id="list">
        <div class="row" id="row1"><b>Anna Keller</b><span>Lunch on Friday?</span><time>10:42</time></div>
        <div class="row" id="row2"><b>City Museum</b><span>New opening hours</span><time>09:15</time></div>
        <div class="row" id="row3"><b>Tom Becker</b><span>Pictures from the lake</span><time>Tue</time></div>
        <div class="row" id="row4"><b>Weather News</b><span>A mild weekend</span><time>Mon</time></div>
      </main>
      <main id="mail" hidden>
        <h3 style="margin:0 0 6px">New opening hours</h3><p>City Museum. From May on we open at nine in the morning.</p>
        <div class="bar"><button id="reply">Reply</button><button id="flag">Flag</button><button id="delete">Delete</button></div>
      </main>
      <main id="composer" hidden>
        ${field('to', 'To')}${field('subject', 'Subject')}
        <label class="field" style="align-items:start"><i>Message</i><textarea id="message" rows="6"></textarea></label>
        <div class="bar"><button id="send" class="main">Send</button><button id="draft">Save draft</button><button id="discard">Discard</button></div>
      </main>
    </div>`,
    `const only = (id) => { hide('list', 'mail', 'composer'); show(id) }
    for (const id of ['row1', 'row2', 'row3', 'row4']) $(id).onclick = () => only('mail')
    $('inbox').onclick = $('drafts').onclick = $('sent').onclick = $('flagged').onclick = () => only('list')
    $('new').onclick = $('reply').onclick = () => only('composer')
    $('send').onclick = $('delete').onclick = $('discard').onclick = () => only('list')`,
  ),
  form: page(
    'Create a profile',
    `<header><b>Garden Club</b></header>
    <main style="max-width:560px"><h3 style="margin:0 0 10px">Create a profile</h3>
      ${field('first', 'First name')}${field('last', 'Last name')}${field('city', 'City')}
      <label class="field"><i>Country</i><select id="country"><option>Austria</option><option>Brazil</option><option>Canada</option></select></label>
      ${field('mail', 'E-mail')}
      <p style="margin:6px 0"><label><input type="checkbox" id="news">I grow vegetables</label></p>
      <div class="bar"><button id="next" class="main">Next</button><button id="back">Back</button></div>
    </main>`,
  ),
  password: page(
    'Garden Club',
    `<header><b>Garden Club</b></header>
    <main style="max-width:560px"><h3 style="margin:0 0 10px">One more step</h3>
      ${field('nick', 'Nickname')}${field('password', 'Password', 'type="password"')}
      <div class="bar"><button id="next" class="main">Next</button><button id="back">Back</button></div>
    </main>`,
  ),
  shop: page(
    'Tea and Cups',
    `<header><b>Tea and Cups</b><input id="search" placeholder="Search for products" size="28"><button id="cart">Cart (0)</button></header>
    <main id="products"><div class="tiles">
      <div class="tile"><div style="background:#9cc4e4"></div><b>Blue cup</b><br>$12.00<br><button id="add1" style="margin-top:8px">Add to cart</button></div>
      <div class="tile"><div style="background:#a8d5a2"></div><b>Green tea</b><br>$8.50<br><button id="add2" style="margin-top:8px">Add to cart</button></div>
      <div class="tile"><div style="background:#e4c49c"></div><b>Honey spoon</b><br>$4.00<br><button id="add3" style="margin-top:8px">Add to cart</button></div>
    </div><p>Free delivery from three products on.</p></main>
    <main id="basket" hidden><h3 style="margin:0 0 6px">Your cart</h3>
      <div class="row"><b>Blue cup</b><span>1 piece</span><button id="more">One more</button><button id="remove">Remove</button></div>
      <div class="bar"><button id="shopping">Keep shopping</button><button id="checkout" class="main">Checkout</button></div></main>
    <main id="payment" hidden><h3 style="margin:0 0 6px">Payment</h3><p>1 product, delivery in two days.</p>
      <div class="bar"><button id="address">Change the address</button><button id="pay" class="main">Pay $12.00</button></div></main>`,
    `const only = (id) => { hide('products', 'basket', 'payment'); show(id) }
    let n = 0
    for (const id of ['add1', 'add2', 'add3']) $(id).onclick = () => ($('cart').textContent = 'Cart (' + ++n + ')')
    $('cart').onclick = () => only('basket')
    $('shopping').onclick = () => only('products')
    $('checkout').onclick = () => only('payment')`,
  ),
  settings: page(
    'Settings',
    `<header><b>Settings</b><input id="search" placeholder="Find a setting" size="28"></header>
    <div class="tabs"><a id="general" class="on">General</a><a id="display">Display</a><a id="sound">Sound</a><a id="about">About</a></div>
    <main id="panel1"><p><label><input type="checkbox" id="clock">Show the clock</label></p>
      <p><label><input type="checkbox" id="weather">Show the weather</label></p>
      <label class="field" style="width:380px"><i>Your name</i><input id="name" value="Guest"></label>
      <div class="bar"><button id="reset">Reset all settings</button></div></main>
    <main id="panel2" hidden><p><label><input type="checkbox" id="dark">Dark mode</label></p>
      <p>Text size: <label><input type="radio" name="size" id="small">Small</label> &nbsp;
      <label><input type="radio" name="size" id="large">Large</label></p>
      <div id="tip" style="display:inline-flex;gap:20px;padding:8px 12px;border-radius:8px;background:#eef2f7">Try the new layout
      <svg id="cross" width="18" height="18" viewBox="0 0 18 18" stroke="#444" stroke-width="2"><path d="M4 4 14 14M14 4 4 14"/></svg></div></main>`,
    `const tab = (id, panel) => ($(id).onclick = () => { hide('panel1', 'panel2'); show(panel); document.querySelector('.on').classList.remove('on'); $(id).classList.add('on') })
    tab('general', 'panel1'); tab('display', 'panel2'); tab('sound', 'panel1'); tab('about', 'panel1')
    $('cross').addEventListener('click', () => { note('cross'); $('tip').remove() })`,
  ),
  notes: page(
    'Notes',
    `<header><b>Notes</b><button id="rename">Rename list</button><button id="later">Show help</button></header>
    <main><textarea id="note" style="width:100%" rows="4"></textarea><textarea id="second" style="width:100%" rows="4"></textarea></main>
    <div class="dialog" id="box" hidden><b>Rename list</b><p><input id="title" style="width:100%"></p>
      <div class="bar" style="justify-content:end"><button id="cancel">Cancel</button><button id="ok" class="main">OK</button></div></div>`,
    `$('rename').onclick = () => { show('box'); $('title').focus() }
    $('ok').onclick = $('cancel').onclick = () => hide('box')
    $('later').onclick = () => setTimeout(() => open('/help', '_blank', 'width=420,height=260,left=120,top=120'), 4000)`,
  ),
  help: page('Help', `<main><b>What are you looking for?</b><p><input id="answer" autofocus style="width:100%"></p></main>`, `$('answer').focus()`),
}
