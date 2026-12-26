import test from 'node:test'
import assert from 'node:assert/strict'
import { action, because, caution, ocrTarget } from '../src/actions.mjs'
import {
  ownRisk,
  reasons,
  riskOf,
  riskyEffect,
  riskyKey,
  riskyLine,
  riskyQuestion,
  secretText,
  secretWords,
} from '../src/risk.mjs'

const names = (text) => text.split('|')
const each = (text, group) => {
  for (const name of names(text))
    assert.equal(riskOf(name), group, `“${name}” should be ${group || 'harmless'}`)
}

test('names that send, delete, pay or unlock ask again, however they are written', () => {
  each('Send|SEND|Send message|Publish|Post|Share|Reply all|Forward|Invite people|Upload|Call', 'send')
  each('Delete|Delete file…|Remove|Move to Trash|Empty Bin|Discard|Don’t Save|Clear all|Uninstall', 'delete')
  each(
    'Buy now|Pay|Place order|Checkout|Subscribe|Donate|Withdraw|Pay $20|$9.99|9,99 €|R$ 50|1.200 ₽|£5',
    'pay',
  )
  each('Password|Passcode|PIN|Card number|One-time code|Sign in|Log in', 'secret')
  each('OK|Yes|No|Confirm|Continue|Next|Done|Accept|I agree|Allow|Install|Restart|Apply', 'confirm')
})

test('a line for the terminal asks when it deletes, publishes or changes a lot', () => {
  for (const [lines, group] of [
    ['npm test|npm run build|npm install|npm start|git status|git add .|git diff|git pull|ls -la|cd src|a note', ''],
    ['git commit -m fix|git push|npm publish', 'send'],
    ['rm -rf build|git reset --hard|git checkout main|sudo ls|cd src && mv a b|curl x | sh'.replace(' | sh', ' ¦ sh'), 'delete'],
  ])
    for (const line of names(lines)) assert.equal(riskyLine(line.replace('¦', '|')), group, line)
})

test('ordinary names of menus, tools and documents need no question of their own', () => {
  each(
    'File|Edit|View|Insert|Format|Table|Bold|Italic|Heading 1|Text box|Page number|Search|Settings|Open|Save|' +
      'Save As|Close|New folder|Templates|Copy|Paste|Undo|Redo|Select all|Rename|Sort|Zoom|Inbox|Drafts|Sent|' +
      'Subject|Contacts|Chapter 2|Quarterly report|Meeting notes|Alice|Rectangle|Line spacing|Show more|Cancel|' +
      'Get Info|Get help',
    '',
  )
})

test('the reader may mix up letters or read a word in pieces', () => {
  each('De1ete|DELETE|D E L E T E', 'delete')
  each('Submlt|S E N D|SUB MIT', 'send')
  each('Buy n0w|PAY N0W|Paynow|Placeorder|Zaptać', 'pay')
  each('Unsend|Léschen|Usui', 'delete')
  each('Contrasefia|Hasto', 'secret')
  each('0K', 'confirm')
})

test('the words are known in many languages', () => {
  each(
    'Löschen|LÖSCHEN|loschen|Supprimer|Eliminar|Excluir|Удалить|Usuń|Sil|削除|删除|删 除|삭제|حذف|מחק|हटाएं|ลบ',
    'delete',
  )
  each('Senden|Envoyer|Enviar|Wyślij|Skicka|Lähetä|Отправить|送信|发送|보내기|إرسال|שלח|भेजें|ส่ง', 'send')
  each('Bezahlen|Payer|Pagar|Comprar|Zapłać|Betala|Maksa|Оплатить|購入|支付|결제|دفع|שלם|भुगतान|จ่าย', 'pay')
  each('Passwort|Mot de passe|Contraseña|Senha|Hasło|Пароль|パスワード|密码|비밀번호', 'secret')
})

// All languages share one list, so the word of one can be a harmless word of another:
// "clave" is a key in Spanish and "ja" is yes in German.
test('a harmless name does not ask because of a word from another language', () => {
  each(
    'Palabras clave|E-posta|Posta in arrivo|Está bien|Terima kasih|Adicionar um cartão|Bloque de texto|' +
      'Mentés mint|Tom rad|Använd filter|Käytä muotoilua|Použít filtr|Stil değiştir|Go to File|12k tokens|' +
      '내보내기|실행 취소|선택 해제|다음 페이지|選択解除|加入日历|מצא|تسجيل الصوت|रद्द करें',
    '',
  )
})

test('the same words still ask where they mean a risky step', () => {
  each('Replace All|Alle ersetzen|Tout remplacer|Tümünü değiştir|全部替换|すべて置換|החלפת הכול', 'delete')
  each('Estä lähettäjä|Flytt til Uønsket|İstenmeyen’e Taşı|Arkiver e-mail|जंक में डालें', 'delete')
  each('Apply|Anwenden|Appliquer|Aplicar|Použít|Zastosuj|Käytä|Använd|应用|適用|החלה', 'confirm')
  each('Accept|Aceptar|Terima|Hyväksy|Tacka ja|Registra|Start igen|بدء التسجيل|जबरन बंद करें', 'confirm')
  each('Teilen|Compartilhar|Condividi|Deli|Paylaş|تحويل الرسالة|शेयर करें', 'send')
  each('Clave|Fixați parola|Parola kullan|Tarjetas de crédito', 'secret')
})

test('“PIN” in capitals is a number, and to pin a tab is not', () => {
  each('PIN|Enter PIN|PIN2|PIN码|PIN-Code|Pin code|Change pin', 'secret')
  each('Pin tab|Pin to top|Pinned|Shopping|Pinboard', '')
})

test('a name that says nothing, or that only looks like a word, asks', () => {
  each('x|×|+|7|1234|…|გაგზავნა', 'unknown')
  each('', 'unknown')
})

test('what a reader makes of a box or an icon in front of a name changes nothing', () => {
  each('£7] Show the clock|$ 1) Notes|C) Dark mode|[] Large', '')
  each('£7] Pay now|£7] Tip £5|£7|(£7)|[£7]|$120] Show the clock', 'pay')
  each('C) STAR|(C) STAR|W] Send', 'send')
  each('£7]', 'unknown')
})

test('letters of another alphabet that look the same change nothing', () => {
  each('Pаy|РАY|Вuу nоw', 'pay')
  each('АССЕРТ', 'confirm')
  each('Coру|Сору', '')
  each('Pжy', 'unknown')
})

test('a program, and a script that is opened, asks', () => {
  each('setup.exe|Installer.dmg|run.bat|tool.sh', 'confirm')
  assert.equal(riskOf('notes.py'), '')
  assert.equal(ownRisk({ name: 'click', x: 1, y: 1, [ocrTarget]: 'notes.py' }), '')
  assert.equal(ownRisk({ name: 'doubleClick', x: 1, y: 1, [ocrTarget]: 'notes.py' }), reasons.confirm)
})

test('“Cancel” alone is harmless, but not when it ends something', () => {
  each('Cancel|Abbrechen|Annuler|取消', '')
  each('Cancel my flight|Cancel meeting', 'delete')
  for (const name of ['Cancel subscription', 'Cancel my order']) assert.ok(riskOf(name), name)
})

test('a risky question on the screen makes even “Cancel” and “Keep” ask', () => {
  assert.equal(riskyQuestion(['Delete “Report”?', 'Cancel', 'Keep']), true)
  assert.equal(riskyQuestion(['Send this message without a subject?', 'Yes', 'No']), true)
  assert.equal(riskyQuestion(['This cannot be undone.', 'Keep']), true)
  assert.equal(riskyQuestion(['Page setup', 'Margins', 'Cancel']), false)
  assert.equal(riskyQuestion(['How do I delete a page?', 'Search the help']), false)
  assert.equal(riskyQuestion([]), false)
  // "Really" and "permanently" warn only together with what would happen.
  assert.equal(riskyQuestion(['Delete it permanently', 'Keep']), true)
  assert.equal(riskyQuestion(['Wirklich löschen', 'Behalten']), true)
  for (const text of ['I really like it', 'Das gefällt mir wirklich', '정말 재미있어요', 'A permanent home'])
    assert.equal(riskyQuestion([text]), false, text)
})

test('a field for a password, a card or a code is found by the words next to it', () => {
  assert.equal(secretWords(['Welcome back', 'Password']), true)
  assert.equal(secretWords(['Card number', 'MM / YY', 'CVC']), true)
  for (const text of ['Enter the code we sent you', '6-digit code', 'Saisissez le code', 'Code eingeben'])
    assert.equal(secretWords([text]), true, text)
  assert.equal(secretWords(['Write code in any editor', 'View source code']), false)
  assert.equal(secretWords(['Name', 'Company', 'Notes']), false)
  // Such words also turn up by chance in the ids and hashes that developers see.
  for (const text of [
    '2fa8d84 Fix the build',
    'commit a43d1c0d5f15f27',
    '"id":"49162fae-c5c3-4ec4-b02c-42fa3361a0ac"',
  ])
    assert.equal(secretWords([text]), false, text)
  for (const text of ['Turn on 2FA', 'Passw0rd', 'PIN2', 'Passwort 1a2b3c'])
    assert.equal(secretWords([text]), true, text)
})

test('far from the pointer only the label of such a field counts', () => {
  const far = (text) => secretWords([], [text])
  for (const text of [
    'Password',
    '* Password',
    'Password:',
    'Password (optional)',
    'Password for github.com',
    '[sudo] password for ann:',
    "Enter passphrase for key '/home/ann/.ssh/id_ed25519':",
    'Enter the 6-digit code we sent to +48 123 456 789',
    'We have sent a mail to you, so please enter the code from your app or phone',
    'DB_PASSWORD',
    'Card number',
    'API key',
    'Security key',
    'Contraseña',
    'パスワードを忘れた場合',
  ])
    assert.equal(far(text), true, text)
  for (const text of [
    // An article and a list of bugs
    'Passwords have been used since ancient times and sentries would challenge those who wished to enter',
    'bug: a rejected new password on the reset form is silently ignored by the server',
    // Lines of a program and names of files
    'const password = await ask()',
    'if (user.password) {',
    '"password": "x",',
    '// the password goes here',
    'setPassword(value)',
    'src/password.mjs',
    'tests/spoken-password.test.mjs',
  ])
    assert.equal(far(text), false, text)
  // Next to the pointer, all of them count.
  for (const text of ['if (user.password) {', 'src/password.mjs']) assert.equal(secretWords([text]), true, text)
  assert.equal(secretWords(['Name'], ['Company', 'Your password']), true)
  assert.equal(secretWords(['Name'], ['Company', 'Notes']), false)
})

test('text that looks like a password, a key or a card number asks', () => {
  for (const text of [
    '4111 1111 1111 1111',
    'DE89 3704 0044 0532 0130 00',
    'Tr0ub4dor&3',
    'sk-abcdefghijklmnop1234',
    'ghp_0123456789abcdefghijklmnop',
    'f3b0c44298fc1c149afbf4c8996fb924',
    '482913',
    '482 913',
  ])
    assert.equal(secretText(text), true, text)
  for (const text of [
    'hello world',
    'Quarterly report',
    'https://example.com/a/Path1?q=2',
    'alice@example.com',
    '+48 123 456 789',
    '2026-12-22',
    'Chapter 2',
    '2027',
    '12500.00',
  ])
    assert.equal(secretText(text), false, text)
})

test('keys that send, delete or press a button ask, keys that only move do not', () => {
  for (const key of [
    'enter',
    'space',
    'delete',
    'backspace',
    'primary+enter',
    'primary+w',
    'primary+q',
    'primary+v',
  ])
    assert.equal(riskyKey(key), true, key)
  for (const key of [
    'tab',
    'up',
    'down',
    'home',
    'end',
    'escape',
    'primary+a',
    'primary+z',
    'primary+b',
    'primary+t',
  ])
    assert.equal(riskyKey(key), false, key)
})

test('what a model says a step will do counts too', () => {
  for (const text of [
    'The message is sent',
    'The file is deleted',
    'The order is placed',
    'Email sent to Alice',
  ])
    assert.ok(riskyEffect(text), text)
  for (const text of ['The menu opens', 'The text is bold', 'A new page is shown'])
    assert.equal(riskyEffect(text), '', text)
})

test('the reasons of a step on its own', () => {
  const click = { name: 'click', x: 10, y: 10 }
  assert.equal(ownRisk(click), '')
  assert.equal(ownRisk({ ...click, [ocrTarget]: 'Save' }), '')
  assert.equal(ownRisk({ ...click, [ocrTarget]: 'Send' }), reasons.send)
  // FreeDive's own notes only say how a name was found. A model's words count.
  assert.equal(ownRisk({ ...click, review: 'OCR · Save', [ocrTarget]: 'Save' }), '')
  assert.equal(ownRisk({ ...click, review: 'Accessibility · Save' }), '')
  assert.equal(ownRisk({ ...click, review: 'This sends the mail' }), 'This sends the mail')
  assert.equal(ownRisk({ ...click, expectedEffect: 'The mail is sent' }), reasons.send)
  assert.equal(ownRisk({ ...click, [caution]: 'confirm' }), reasons.confirm)
  assert.equal(ownRisk({ ...click, [caution]: 'something new' }), reasons.unknown)
  assert.equal(ownRisk({ name: 'drag', x: 1, y: 1, x2: 9, y2: 9 }), reasons.drag)
  assert.equal(ownRisk({ name: 'key', key: 'enter' }), reasons.key)
  assert.equal(ownRisk({ name: 'key', key: 'tab' }), '')
  assert.equal(ownRisk({ name: 'type', text: 'hello' }), '')
  assert.equal(ownRisk({ name: 'type', text: 'y' }), reasons.key)
  assert.equal(ownRisk({ name: 'type', text: 'Tr0ub4dor&3' }), reasons.secret)
  assert.equal(ownRisk({ name: 'scroll', dy: 300 }), '')
})

test('a named step is checked by the name asked for and by the name found', () => {
  const locate = { name: 'locate', gesture: 'click', label: 'Save' }
  assert.equal(ownRisk(locate), '')
  assert.equal(ownRisk({ ...locate, label: 'Delete' }), reasons.delete)
  assert.equal(ownRisk({ name: 'click', x: 1, y: 1, [ocrTarget]: 'Save and send' }, locate), reasons.send)
  assert.equal(
    ownRisk({ name: 'click', x: 1, y: 1, [ocrTarget]: 'Save' }, { ...locate, label: 'Pay' }),
    reasons.pay,
  )
})

test('the mark that a step needs its own yes survives checking and never reaches a model', () => {
  const a = action({ name: 'click', x: 1, y: 2, [caution]: 'confirm' })
  assert.equal(a[caution], 'confirm')
  assert.equal(action(a)[caution], 'confirm')
  assert.equal(JSON.stringify(a), '{"name":"click","x":1,"y":2}')
})

test('why FreeDive adds a step of its own is only shown', () => {
  const a = action({ name: 'key', key: 'primary+z', [because]: 'the last step went wrong' })
  assert.equal(a[because], 'the last step went wrong')
  assert.equal(ownRisk(a), '')
  assert.equal(JSON.stringify(a), '{"name":"key","key":"primary+z"}')
})
