// The words behind steps that a person approves one by one, even after one yes for
// a whole list: sending, deleting, paying, passwords, and whatever settles a
// question for good. src/risk.mjs decides with them.
//
// The words are separated by commas. "delet" matches every word that starts with
// it, "bin." only the whole word, "=no" only a name that says nothing else. A word
// of a script without spaces or capitals matches anywhere. Accents and capitals do
// not matter. "hasto" and "lesch" are what a text reader can make of "hasło" and
// "lösch". When in doubt, add the word: it costs one more question.

// Languages with a list here, by the first part of their code.
export const languages = new Set(
  (
    'en zh es pt fr de it nl pl tr ru uk sv da nb nn no fi cs sk hu ro el id ms vi ja ko ar he iw hi th ' +
    'ca hr sr bs sl bg'
  ).split(' '),
)

const remove = [
  // English
  'delet, remov, erase., erasing, discard, trash, bin., wipe., wiping, clear., clearing, empty., reset, uninstall, ' +
    'unpublish, revok, overwrit, replac, deactivat, terminat, destroy, purg, shred, revert, restor, rollback, ' +
    'roll back, drop., truncat, cut., recycle, detach, disconnect, unlink, unpair, forget., archive., leave., ' +
    '=ban, ban user, ban member, ban from, ban account, kick., block., spam., junk., unfriend, unfollow, ' +
    'unsubscri, don t save, dont save, do not save, without saving, format disk, format drive, format volume, ' +
    'format usb, factory, close account, close my account, rubbish, unsend',
  // Spanish, Catalan
  'elimin, borrar, borra., borrado., borrada., borre, suprim, suprem, quitar., quita., quite., descart, vaciar, ' +
    'vacia., buidar, buida., papelera, paperera, desinstal, restablec, restabl, restaur, sobrescrib, sobreescri, ' +
    'reemplaz, reemplac, substitu, sustitu, no guardar, no guardes, no desar, no desis, desactiv, revoc, bloque, ' +
    'cortar., corta., retalla, olvidar, olvida., oblida, archivar., archiva., arxiva., destru, abandon, ' +
    'salir del grupo, dar de baja, darse de baja, desassign, esborrar, esborra., esborreu, esborri, buid, surt., ' +
    '=salir, anul la la subscri, desconnect, desconect, desenlaz, basurer, basura, omet., deixa de segu, ' +
    'dejar de segu, deja de segu, esborram',
  // Portuguese
  'excluir, exclua, exclusao, apaga, apague, remover, remova, limpar, limpe., esvazi, lixeira, lixo., reciclagem, ' +
    'redefin, repor., reponha, sobrescrev, sobrepo, nao salvar, nao guardar, nao gravar, desativ, revog, recortar, ' +
    'esquec, arquivar., arquive., zerar, desvincul, descadastr, sair do grupo, ignorar alterac, =ignorar, ' +
    'anular a subscri, restabelec, desassoci, desconect, deixar de segu',
  // French
  'supprim, suppression, effac, enlev, retirer, corbeille, vider., videz la, videz le, videz votre, reinitialis, ' +
    'desinstall, ecras, remplac, retabl, revoqu, ne pas enregistrer, ne pas sauvegarder, sans enregistrer, bloqu, ' +
    'couper., oublier, archiver., resili, detrui, jeter., dissoci, quitter le groupe, desabonn, desinscri, ' +
    'poubelle, =quitter, ne plus suivre',
  // German
  'losch, geloscht, entfern, papierkorb, leeren., leere., geleert, verwerf, verwirf, verworfen, nicht speichern, ' +
    'nicht sichern, ohne speichern, zurucksetz, zuruckgesetzt, deinstall, uberschreib, ersetz, widerruf, ' +
    'deaktivier, kundig, stornier, vernicht, wiederherstell, ausschneid, trennen., vergess, archivier, blockier, ' +
    'sperren., verlassen., formatier, bereinig, abbestell, letzte version, zur letzten version, entfolg, ' +
    'nicht mehr folgen, teilnahme beenden, vergiss, lesch',
  // Italian
  'cancell, rimuov, rimoz, svuot, cestin, scarta, non salvare, non registrare, disinstall, reimpost, ripristin, ' +
    'sostitu, sovrascriv, disattiv, disdi, tagli., taglia., dimentic, archivia., blocc, distrugg, inizializz, ' +
    'scolleg, azzera, abbandona, non seguire, elimin',
  // Dutch
  'verwijder, wis., wissen., gewist, prullen, leeg., leegmak, legen., niet bewaren, niet opslaan, bewaar niet, ' +
    'gooi, herstel, opnieuw instellen, stel opnieuw in, overschrijf, vervang, intrekk, trek in, deactiveer, ' +
    'opzegg, zeg op, knip, vergeet, archiveer, blokkeer, vernietig, ontkoppel, verlaat, verlaten, =opnieuw, ' +
    'vuilnisbak, vorige versie, zet terug, meld me af, ontvolg, verbreek, koppel los',
  // Polish
  'usun, usuw, skasuj, kasuj, wyczysc, oprozni, kosz., kosza., odrzuc, nie zapisuj, nie zachowuj, odinstal, ' +
    'zresetuj, resetuj, wymaz, zastap, zamien, nadpisz, nadpisa, nadpisyw, przywroc, przywrac, odwolaj, uniewazni, ' +
    'dezaktyw, wytnij, zapomnij, archiwiz, zablok, blokuj, zniszcz, opusc, sformat, formatuj, odlacz, rozlacz, ' +
    'wyzeruj, wyjdz., opuszcz, przestan obserw, wyrzuc, usui',
  // Turkish
  'sil., silin, silme, kaldir, cop., cope., bosalt, temizle, kaydetme, sifirla, geri yukle, degistir, uzerine yaz, ' +
    'engelle, unut., kes., arsivle, devre disi, ayril., aboneligi iptal, siparisi iptal, baglantiyi kes, cikar., ' +
    'cikart, degisikliklerden vazgec, takibi birak, etkisizles, kaldirma, cik., =geri al',
  // Russian, Bulgarian
  'удал, изтри, премахн, стереть, сотри, стира, очист, изчист, корзин, кошче, сброс, нулира, не сохран, ' +
    'без сохран, не записва, не запазва, деинстал, замен, замян, перезапис, презапис, восстанов, възстанов, ' +
    'отозвать, отзыв, отключ, отсоедин, деактив, вырез, изреж, забыть, забрав, архивир, заблок, блокир, уничтож, ' +
    'унищож, покинуть, напусн, выброс, форматир, отписа, убрать, убери, мусор, вернуть., уйти., разъедин, ' +
    'не следить',
  // Serbian and others in Cyrillic
  'обриши, брис, избриши, уклони, испразни, поништи, замени, деинсталир',
  // Ukrainian
  'видал, вилуч, стерти, кошик, смітник, не зберігати, не зберегти, без збереження, скину, скида, замін, віднов, ' +
    'відклик, вимкн, вимика, відключ, відʼєдн, виріз, забути, архів, знищ, відпис, форматув, деінстал, повернути., ' +
    'блокув, покинути, не стежити, відкинут, прибрати, відвʼяз',
  // Swedish, Danish, Norwegian
  'ta bort, tag bort, radera, slang, papperskorg, papirkurv, papirkorg, tom., tomma., spara inte, gem ikke, ' +
    'arkiver ikke, ikke arkiver, ikke lagre, lagre ikke, ikke gem, rensa, rens., ryd., aterstall, nulstil, ' +
    'nullstill, tilbakestill, avinstaller, afinstaller, ersatt, erstat, skriv over, overskriv, aterkall, ' +
    'tilbagekald, tilbakekall, inaktiver, deaktiver, sag upp, opsig, si opp, klipp ut, klip., klipp., glom., ' +
    'glem., arkiver, blocker, bloker, blokker, lamna, forlad, forlat, slet., slett., slette, fjern, gendan, ' +
    'gjenopprett, koble fra, koppla fran, frakobl, avsluta prenumeration, avmeld, afmeld, avregistrer, radering, ' +
    'sudda, nollstall, skrap., aterga, aterskap, sluta folj, avaktiver, sletting, forkast, soppel, slutt a folg, ' +
    'trekk tilbake, tilbagestil, afbryd, ignorer aendr, holde op med at folg, slippe',
  // Finnish
  'poist, havit, roskakor, tyhjenna, ala tallenna, hylka, nollaa, palauta, korvaa, ylikirjoita, leikkaa, unohda, ' +
    'arkistoi, esta kaytto, irrota, katkaise, roskiin, palaa aiemp, palaa edell, esta., lopeta seuraam',
  // Czech, Slovak
  'smaz, zmaz, vymaz, odstran, kos., kose., vyprazdn, zahod, neukladat, neulozit, odinstal, obnov, nahrad, ' +
    'prepsat, prepisat, prepis, odvolat, zrusit predplat, zrusit objedn, vyjmout, vystrihn, zapomen, zabudn, ' +
    'archivov, zablok, znic, opustit, odpoj, odhlasit odber, odebrat, odeber, vynul, vratit., nesledovat, ' +
    'nenasled, neodober, vycist, do kosa, blokov, deaktiv, odejit., odist., zahad',
  // Hungarian
  'torol, torles, torli, eltavolit, kuka., lomtar, urit, elvet, ne mentse, nincs mentes, mentes nelkul, ' +
    'visszaallit, alaphelyzet, csere, felulir, visszavon, letilt, kivag, elfelejt, archival, megsemmisit, ' +
    'levalaszt, leiratkoz, mentes melloz, kukaba., a kukaba, lecserel, kicserel, blokkol, tavoz, kovetes megsz, ' +
    'kapcsolat bont, bontas., inaktival, kidob',
  // Romanian
  'sterg, elimina, inlatur, golest, goliti, nu salva, renunt, dezinstal, restabil, inlocui, suprascri, revoca, ' +
    'dezactiv, decup, taie., arhiv, blocheaz, blocare, distrug, paras, dezabon, degaj, in cos., cosul., =cos, ' +
    'reveniti, blocati, opriti urmar, oprire urmar, disocia, parasi, arunca',
  // Greek
  'διαγρ, αφαιρ, καταργ, σβησ, σβηστ, απορρι, καδο, αδειασ, εκκαθαρ, μην αποθηκ, χωρις αποθηκ, επαναφορ, αντικατ, ' +
    'απεγκατ, ανακλησ, απενεργ, αποκοπ, ξεχαστ, αρχειοθ, αποκλεισ, αποχωρ, αποσυνδ, να μη γινει αποθ, ' +
    'μη γινει αποθ, ανακτησ, απεγγραφ, διακοπη παρακ, αποδεσμ',
  // Indonesian, Malay
  'hapus, padam, buang, sampah, kosongkan, jangan simpan, bersihkan, atur ulang, setel ulang, tetapkan semula, ' +
    'copot, nyahpasang, ganti, timpa, pulihkan, cabut, nonaktif, nyahaktif, potong, lupakan, arsip, arkib, blokir, ' +
    'sekat., hancur, putuskan, penghapus, lepas., lepas tautan, kembalikan, tinggalkan, berhenti, memadam, ' +
    'menggantik, nyahlang, nyahikut, nyahpaut, pencopot, abaikan perub',
  // Vietnamese
  'xoa., go bo, loai bo, thung rac, don sach, khong luu, dung luu, dat lai, khoi phuc, thay the, ghi de, ' +
    'go cai dat, huy dang ky, huy don, luu tru, =chan, chan nguoi, chan lien he, chan so, chan tai khoan, ' +
    'chan tin nhan, roi khoi, ngat ket noi, vo hieu, phuc hoi, thu hoi, =quen, quen mang, quen thiet bi, roi di, ' +
    'bo theo doi, huy lien ket',
  // Croatian, Slovenian
  'izbris, obris, ukloni, odstrani, isprazn, izprazn, nemoj spremiti, ne spremi, ne shrani, ne spremaj, odbaci, ' +
    'zavrzi, deinstal, zamijeni, zamenjaj, vrati izvorn, ponasta, vrati., obnovi, opozovi, prepisi, izrez, ' +
    'zaboravi, pozabi, arhivir, blokiraj, unisti, napusti, zapusti, smece, kos., brisanj, ocisti, oporavi, ' +
    'pisi preko, presnimi, prestani prat, odspoji, deaktivir, deaktivac, povuci, pocisti, smeti, povrni, prenehaj, ' +
    'razveljav, otkvaci, odpni',
  // Chinese
  '删, 刪, 移除, 清除, 清空, 清理, 擦除, 抹掉, 清掉, 废纸篓, 廢紙簍, 回收站, 資源回收, 垃圾, 丢弃, 丟棄, 放弃, 放棄, 不保存, 不要保存, 不儲存, 不要儲存, 不存储, 不要存储, ' +
    '不存檔, 不存档, 重置, 重設, 重设, 还原, 還原, 恢复, 恢復, 回復, 替换, 替換, 取代, 覆盖, 覆蓋, 覆寫, 卸载, 卸載, 解除安裝, 移除安裝, 撤回, 撤销授权, 吊销, 撤銷, 注销, ' +
    '註銷, 停用, 取消订阅, 取消訂閱, 取消订单, 取消訂單, 退订, 退訂, 剪切, 剪下, 忘记, 忘記, 归档, 封存, 屏蔽, 封鎖, 拉黑, 销毁, 銷毀, 格式化, 解绑, 解除, 断开, 斷開, 中斷, ' +
    '退出群, 离开, 離開, 清洗, 复位, 復位, 复原, 復原, 捨棄, 舍弃, 取消訂閲, 取消關注, 取消关注, 取消關聯, 抹除, 移到废纸篓, 阻止, 阻擋, 阻挡',
  // Japanese
  '削除, 消去, =消す, を消す, すべて消す, ゴミ箱, 空にする, 破棄, 保存しない, リセット, 初期化, 復元, 置き換, 置換, 上書き, アンインストール, 解約, 退会, 無効, カット, 切り取, ' +
    'アーカイブ, ブロック, 解除, 外す, 切断, 取り外, クリア, 退出, 取り除, フォーマットする, ディスクのフォーマット, ドライブのフォーマット, をフォーマット, 消し, 捨て, フォローをやめ, ' +
    '登録解除, 配信停止, 使用停止, 取り下げ',
  // Korean
  '삭제, 제거, 지우, 지움, 지운, 휴지통, 비우, 버리, 버림, 폐기, 저장 안, 저장하지, 저장 않, 초기화, 재설정, 복원, 복구, 대치, 바꾸기, 덮어쓰, 해제, 철회, 구독 취소, ' +
    '주문 취소, 해지, 탈퇴, 비활성, 오려두, 잘라내, =보관, 보관하기, 보관 처리, 차단, 파기, 나가기, 포맷하기, 디스크 포맷, 드라이브 포맷, 포맷 시작, 복귀, 팔로우 취소, 언팔로우, ' +
    '연결 끊, 없애기, 치우기',
  // Arabic, Hebrew
  'حذف, احذف, إزالة, أزل, مسح, امسح, محو, سلة, المهملات, إفراغ, تفريغ, تجاهل, عدم الحفظ, لا تحفظ, بدون حفظ, ' +
    'عدم حفظ, إعادة تعيين, إعادة ضبط, استعادة, استبدال, إلغاء التثبيت, إلغاء الاشتراك, إلغاء الطلب, إبطال, تعطيل, ' +
    'قص, نسيان, أرشفة, حظر, تدمير, مغادرة, قطع الاتصال, استبعاد, إعادة التعيين, إرجاع, كتابة فوق, فك الربط, ' +
    'إلغاء الحفظ, إلغاء المتابعة, إلغاء الربط, تخلص',
  'מחק, מחיק, הסר, אשפה, רוקן, ריקון, השלך, אל תשמור, ללא שמירה, לא לשמור, איפוס, אפס, שחזר, שחזור, החלף, החלפה, ' +
    'ביטול מנוי, בטל מנוי, בטל הזמנה, השבת, גזור, גזיר, שכח, ארכיון, חסום, חסימה, עזוב, נתק, ניתוק, מחוק, להסיר, ' +
    'הסרה, ביטול השינוי, ביטול שינוי, ניקוי, =פח, עזיבה, ביטול המינוי, ביטול הרישום, הפסקת המעקב, ביטול קישור, ' +
    'ביטול ההרשאה, ביטול הגישה, לרוקן',
  // Hindi, Thai
  'हटा, मिटा, डिलीट, रद्दी, ट्रैश, खाली, सेव न, न सहेजें, नहीं सहेजें, सहेजें नहीं, रीसेट, पुनर्स्थापित, =बदलें, ' +
    'सभी बदलें, सब बदलें, फ़ाइल बदलें, अधिलेख, अनइंस्टॉल, रद्द, अक्षम, =कट, कट करें, कट कर, भूल, संग्रह, ब्लॉक, ' +
    'नष्ट, डिस्कनेक्ट, खारिज, साफ़, रिवर्ट, रीस्टोर, ओवरराइट, छोड़ें, निष्क्रिय, याद न, अनफ़ॉलो, त्याग, को बदलें',
  'ลบ, ถังขยะ, ล้าง, ทิ้ง, ไม่บันทึก, ไม่ต้องบันทึก, รีเซ็ต, กู้คืน, แทนที่, เขียนทับ, ถอนการติดตั้ง, ' +
    'ยกเลิกการสมัคร, ยกเลิกคำสั่งซื้อ, ปิดใช้, ตัด, ลืม, เก็บถาวร, บล็อก, ปิดกั้น, ทำลาย, ออกจากกลุ่ม, ' +
    'เลิกติดตั้ง, เอาออก, เอาทั้งหมดออก, แปลงกลับ, =ออก, เลิกเชื่อมโยง, เลิกติดตาม, นำออก, ย้ายไปที่ถัง',
]

const send = [
  // English
  'send, submit, submission, publish, post., posting., repost, share., sharing., reshare, tweet, retweet, reply., ' +
    'reply all, forward., invit, upload., broadcast, call., calling., dial., push., merge., deploy., release., ' +
    'commit., comment., follow., join., connect., vote., upvote, downvote, =like, =star, =react, print., fax., ' +
    'live stream, stream now, =report, report abuse, report user, report post, nudge., poke., message all, ' +
    'email this, mail this, request., request access, request a, request to, chat with, start chat',
  // Spanish, Catalan
  'enviar, envia, envie, envio, mandar., manda., public, compart, respond, respuesta, respon., reenv, invit, ' +
    'convida, subir., sube., cargar., carga., pujar., puja., carregar, llamar, llama., llamada., truca, difund, ' +
    'transmit, comentar, comenta., seguir., unirse, unirme, unete, conectar, connecta, imprimir, imprime, ' +
    'imprimeix, twittea, tuitea, uneix, accedeix, segueix, enllaca., informa n, fusiona, solicit, sollicit, ' +
    'peticio, peticion, escribir a',
  // Portuguese
  'mande., compartilh, partilh, postar, postagem, encaminh, reencaminh, convid, convite, carregue, ligar., ligue., ' +
    'chamada., chamar., comente., siga., participar, participe, conecte., enviando, ligacao, impressao, aceder, ' +
    'estabelecer ligac, pedir acesso, falar com, respost',
  // French
  'envoi, envoy, soumett, soumiss, publi, partag, repond, repondre, transmett, transfer, televers, ' +
    'mettre en ligne, diffus, appel., appeler, appelez, commenter., suivre., rejoin, connecter., connectez, ' +
    'imprim, se joindre, joindre., impression, reponse, demander., demande., demandez, demander l acces',
  // German
  'absend, abschick, versend, verschick, gesendet, schick, ubermitt, veroffentlich, posten., teile., teilen., ' +
    'freigeb, freigabe, antwort, weiterleit, einlad, einladen, hochlad, anruf, anrufen, telefonier, kommentier, ' +
    'folgen., beitret, beitrag, verbinden., drucken., druck., ausdrucken, einreich, livestream, teilnehm, vernetz, ' +
    'fusionier, anfrag, anforder, zugriff anfordern',
  // Italian
  'invia, invio., inviar, inviat, inviand, spedi, pubblic, condivi, rispondi, risposta, inoltr, carica., caricar, ' +
    'chiama, telefona, trasmett, commenta., segui., unisciti, partecipa, collega, connetti, stampa., stampare, ' +
    '=entra, richied, richiest, unisc, stampe',
  // Dutch
  'verstuur, verstur, verzend, verzond, stuur, sturen., indien, dien in, deel., delen., plaats., plaatsen., ' +
    'antwoord, beantwoord, doorstur, uitnodig, nodig uit, bel., bellen., opbellen, reageer, volg., volgen., ' +
    'deelnem, neem deel, verbind, afdruk, druk af, uitzend, antw., aan allen, meld aan, verzoek, vraag aan, ' +
    'vraag om, verbinding maken',
  // Polish
  'wysl, wysyl, przesl, przesyl, opublik, publikuj, udostepn, odpowied, przekaz, zapros, zapraszaj, zadzwon, ' +
    'polacz, polaczenie, nadaj, skomentuj, komentuj, obserwuj, dolacz, drukuj, wydrukuj, zglos, zaloz konto, ' +
    'zaloz grupe, lacz., przylacz, wydruk, drukowan, popros, prosba, dolacz do, wysta',
  // Turkish
  'gonder, yayinla, yayimla, paylas, yanitla, yanit., cevapla, ilet., davet, yukle., yukleyin, takip et, katil, ' +
    'baglan., baglanin., baglantiyi, yazdir, yorum yap, telefon et, arama yap, tweetle, =ara, arama., istek., ' +
    'iste., baski., baglayin',
  // Russian, Bulgarian
  'отправ, посла, изпра, опублик, публик, подел, сподел, ответ, отговор, перес, препра, приглас, покан, загруз, ' +
    'качване., качи., качете, позвон, звон, вызов, вызв, обажд, обади, комментир, комент, коментир, подпис, ' +
    'следить, последва, присоедин, присъедин, подключ, свърж, печат, распечат, размест, трансл, излъч, ' +
    'общий доступ, поместить, напечат, связать, запрос, попросить, слать, приглаш',
  // Serbian and others in Cyrillic
  'пошаљи, шаљи, објави, дели., подели, одговори, проследи, позови, отпреми, штампај, коментариши, прати., придружи',
  // Ukrainian
  'надісл, надсил, відправ, опублік, публік, поділ, пошир, відпов, пересл, перешл, запрос, запрош, завантаж, ' +
    'вивантаж, телефон, дзвін, дзвон, виклик, комент, підпис, приєдн, підключ, друк, надрук, слати, передати., ' +
    'подати., спільний доступ, розміст, допис, зателеф, аудіовикл, запит, злити, ширити, відісл, ділит, подзвон, ' +
    'підʼєдн, зʼєдн, надати.',
  // Swedish, Danish, Norwegian
  'skicka, sand., publicer, publiser, offentligg, dela., delar., =del, del med, del denne, del din, del skaerm, ' +
    'del skjerm, del dokument, del fil, del link, del lenke, del mappe, del side, del video, del placering, ' +
    'del posisjon, del kalender, del album, del via, del nu, lagg upp, sla op, legg ut, svara., svar., ' +
    'vidarebefor, videresend, bjud in, inbjud, inviter, ladda upp, last opp, laste opp, ring., ringa., ringe., ' +
    'kommenter, folj., folg., ga med, bli med, delta., deltag, deltag i, anslut, tilslut, koble til, skriv ut, ' +
    'udskriv, forbind, posta., gor inlagg, samtal., deling., delning., tryck., begar, forfrag, foresp, be om., ' +
    'anmod, rapporter, indsend, tilmeld, vaer med, tilknyt, innsend, foj till',
  // Finnish
  'laheta, lahetys, julkaise, jaa., vastaa., valita, kutsu, lataa., soita, kommentoi, seuraa., liity, yhdista, ' +
    'tulosta, postaa, kaikille., puhelu., tulostus, pyyda, pyynto, jakam',
  // Czech, Slovak
  'odesl, odosl, posli, posila, poslat, zasla, publik, zverejn, sdil, zdiel, odpov, prepos, pozv, pozva, nahra, ' +
    'zavola, volat, volani, koment, sledov, sleduj, pripoj, vytiskn, tisk., tlac, vytlac, hovor., propojit, ' +
    'prepojit, tisknout, zazdie, zazad, pozada, pozadav, poziad, sdilen, spojit s, zadost, ziadost',
  // Hungarian
  'kuld, elkuld, bekuld, kozze, megoszt, valasz, tovabbit, meghiv, feltolt, hivas, hiv., kovet., kovess, ' +
    'csatlakoz, nyomtat, hozzaszol, komment, posztol, benyujt, bejegyz, kapcsolodas, osszekapcs, kerelmez, keres., ' +
    'igenyles, kerelem',
  // Romanian
  'trimit, expedi, posteaz, partaj, distribu, raspun, redirect, incarc, apel., apelea, suna., coment, urmarest, ' +
    'alatur, conect, imprima., tipar, transmit, postati, apelati, apelare, participa, solicit, cereti',
  // Greek
  'αποστολ, στειλ, αποστειλ, υποβολ, υποβαλ, δημοσι, κοινοπ, κοινη χρηση, απαντ, προωθ, προσκλ, προσκαλ, μεταφορτ, ' +
    'ανεβασ, κληση, κλησε, καλεστ, σχολι, ακολουθησ, συμμετ, συνδεσ, εκτυπ, μεταδοσ, αναρτησ, αιτημα, συγχωνευ, ' +
    'κληθ',
  // Indonesian, Malay
  'kirim, hantar, terbit, siarkan, bagikan, kongsi, balas, terusk, majukan, undang, jemput, unggah, muat naik, ' +
    'panggil, telepon, telefon, hubungi, komentar, komen., ikuti, ikut., gabung, sertai, sambung, hubungkan, ' +
    '=cetak, cetak dokumen, cetak halaman, cetak sekarang, cetak semua, cetak file, serahkan, berbagi, bergabung, ' +
    'siar., minta., permintaan, mengirim, menghantar',
  // Vietnamese
  'gui., =dang, dang bai, dang tai, dang len, dang tin, dang anh, dang video, dang ngay, chia se, tra loi, ' +
    'chuyen tiep, =moi, moi ban, moi thanh vien, moi tham gia, loi moi, tai len, goi., binh luan, theo doi, ' +
    'tham gia, ket noi, phat hanh, xuat ban, nop., =in, yeu cau, gui di',
  // Croatian, Slovenian
  'posalji, salji., poslji, objav, podijel, dijeli., deli., skupna raba, odgovori, proslijed, posredu, pozov, ' +
    'pozovi, povabi, prenesi, ucitaj, nalozi, nazovi, poklici, komentir, prati., sledi., pridruzi, poveza, spoji, ' +
    'ispis, natisni, tiskaj, predaj., oddaj., pristupi, povezi, slanje, pozivnic, poziv., zovi, zatraz, zahtjev, ' +
    'zahtev, dijeljenj, deljenj, delite., tiskanj, natis., odgovor, prosnj',
  // Chinese
  '发送, 發送, 傳送, 传送, 发布, 發佈, 發布, 发表, 發表, 发出, 發出, 提交, 送出, 分享, 共享, 共用, 转发, 轉發, 轉寄, 回复, 回覆, 答复, 答覆, 邀请, 邀請, 上传, 上傳, 推送, ' +
    '合并, 合併, 部署, 呼叫, 拨打, 撥打, 拨号, 撥號, 打电话, 打電話, 致电, 致電, 通话, 通話, 评论, 評論, 留言, 关注, 關注, 追蹤, 点赞, 點讚, 按讚, 加入, 连接, 連接, 連線, ' +
    '打印, 列印, 投票, 直播, 寄出, 寄送, 寄信, 发消息, 發訊息, 发帖, 發文, 公开, 公開, 举报, 舉報, 檢舉, 广播, 廣播, 张贴, 張貼, 参加, 參加, 参与, 參與, 请求, 請求, 申请, ' +
    '申請, 要求, 邀約',
  // Japanese
  '送信, 送る, 投稿, 公開, 共有, 返信, 転送, 招待, アップロード, 発信, 電話, 通話, コメント, フォロー, いいね, 参加, 接続, 印刷, プリント, 提出, 配信, シェア, ツイート, ポスト, ' +
    'プッシュ, マージ, デプロイ, リリース, コミット, 発行, 呼び出, 応募, 報告, 連携, リクエスト, 要求, 依頼, 送付, 参加する',
  // Korean
  '보내, 전송, 발송, 제출, 게시, 발행, 공개, 공유, 답장, 회신, 응답, 댓글, 전달, 초대, 업로드, 올리기, 전화, 통화, 팔로우, 좋아요, 참여, 참가, 연결, 인쇄, 프린트, 배포, ' +
    '푸시, 병합, 방송, 신고, 참석, 요청, 부치기, 문의하기',
  // Arabic, Hebrew
  'إرسال, أرسل, نشر, انشر, مشاركة, شارك, الرد, رد على, إعادة توجيه, دعوة, ادع, رفع, تحميل, اتصال, اتصل, مكالمة, ' +
    'تعليق, متابعة, انضم, انضمام, طباعة, اطبع, =تقديم, تقديم الطلب, تقديم طلب, تقديم الآن, =قدم, قدم الآن, ' +
    'قدم طلب, بث, إبلاغ, =رد, توصيل, دمج, فاكس, مطالبة, إلحاق',
  'שלח, שליח, פרסם, פרסום, שתף, שיתוף, השב, העבר, הזמן, הזמנ, העלה, העלא, התקשר, חייג, =שיחה, שיחה קולית, ' +
    'שיחת וידאו, שיחת וידיאו, שיחת טלפון, תגובה, הגב, עקוב, הצטרף, התחבר, =חבר, חבר מחדש, הדפס, הגש, שדר, דווח, ' +
    'שלוח, תשובה, חיוג, הצטרפות, חיבור, בקשה, בקשת, מיזוג, להתקשר, לשתף, לפרסם',
  // Hindi, Thai
  'भेज, सबमिट, प्रकाशित, पोस्ट, शेयर, साझा, जवाब, उत्तर, अग्रेषित, फ़ॉरवर्ड, आमंत्र, अपलोड, =कॉल, कॉल करें, ' +
    'कॉल कर, वीडियो कॉल, टिप्पणी, फ़ॉलो, शामिल, कनेक्ट, प्रिंट, जमा करें, प्रसारण, दर्ज करें, जुड़, अनुरोध, मर्ज',
  'ส่ง, เผยแพร่, โพสต์, แชร์, แบ่งปัน, ตอบ, เชิญ, อัปโหลด, อัพโหลด, โทร, ความคิดเห็น, ติดตาม, เข้าร่วม, เชื่อมต่อ, ' +
    'พิมพ์, ถ่ายทอด, รายงาน, เชื่อม, คำขอ, ขอการเข้าถึง, ผสาน',
]

const pay = [
  // English
  'pay., paying, payment, payments, prepay, paypal, purchas, buy., buying, order., place order, place your order, reorder, checkout, check out, ' +
    'place bid, subscrib, subscription., donat, transfer, withdraw, deposit, invest., investing, investment, ' +
    'trade., trading, sell., selling, bid., book., booking, reserve, reservation, rent., renew, redeem, top up, ' +
    'topup, tip., charge., refund, billing, wager, bet., stake., swap., mint., add funds, add money, cash out, ' +
    'cashout, free trial, trial., bribe, sponsor',
  // Spanish, Catalan
  'pagar, paga., pague, pagui, pago., pagos., pagament, comprar, compra., compre., compras., pedido, pedir., ' +
    'comanda, encarg, suscrib, suscripci, subscriu, donar., dona., donacion, donacio, transfier, retirar., ' +
    'retira., invertir, invierte, inversion, vender, vende., vendre, reserva, reserve, alquil, renov, canje, ' +
    'bescanvi, recarg, propina, finalizar compra, tramitar, apostar, apuesta, probar gratis, prueba gratis, lloga, ' +
    'afegeix diners, reembors, subscripci, anadir dinero, agregar dinero',
  // Portuguese
  'pagamento, encomend, assinar., assine., assinatura, inscrev, doar., doacao, doe agora, sacar., saque., ' +
    'investir, aluga, alugue, resgat, recarreg, gorjeta, finalizar, aposta, aposte, pix., boleto, teste gratis, ' +
    'levantar., adicionar dinheiro, contribuir, reembols',
  // French
  'payer., payez, paiement, achet, achat, commander., commande., commandez, abonn, faire un don, donner., ' +
    'virement, virer., retrait, depos, investir, vendre, vendez, reserver, reservez, louer., louez, renouvel, ' +
    'echang, recharg, pourboire, parier., essai gratuit, regler., contribuer, contribuez, rembours, ' +
    'ajouter de l argent',
  // German
  'zahlen., zahle., zahlung, zahlbar, zahlt., bezahl, kauf, bestell, abonnier, abonnement, abo., spende, uberweis, ' +
    'abheb, einzahl, investier, verkauf, handeln., bieten., gebot., buchen., buchung, reservier, mieten., miete., ' +
    'verlanger, einlos, auflad, trinkgeld, kasse., kostenpflicht, kostenlos test, gratis test, wetten., erneuern., ' +
    'geld hinzu, kostenpfl, erstatt',
  // Italian
  'pagare, pagament, acquist, ordina., ordine., ordinare, abbon, donare., donazione, bonific, trasferi, preliev, ' +
    'prelev, versa., versament, investi., vendi., prenot, affitt, noleggi, rinnov, riscatt, ricaric, mancia, ' +
    'scommett, cassa., prova gratuita, prova gratis, contribuisci, rimbors, aggiungi denaro',
  // Dutch
  'betaal, betal, koop., kopen., aankoop, bestel, abonneer, abonnee, doneer, overmak, overboek, overschrijv, ' +
    'opnemen., stort., storten, investeer, verkoop, bied., bieden, boek., boeken., boeking, reserveer, huur, ' +
    'huren., verleng, inwissel, opwaardeer, fooi, afreken, proefperiode, probeer gratis, kassa., neem op., ' +
    'vernieuw., terugbetaal, geld toevoegen',
  // Polish
  'zaplac, platn, plac., placenie, kup., kupuj, kupic, zakup, zamow, subskryb, przelej, przelew, wyplac, wplac, ' +
    'zainwest, inwest, sprzedaj, licyt, zarezerw, rezerw, wynajm, odnow, doladuj, napiwek, darowizn, wesprzyj, ' +
    'kasa., do kasy, wyprobuj, splac, subskryp, zwrot., dodaj pieniadze, zapta, ptac., ptatn',
  // Turkish
  'ode., odeme, odeyin, satin al, siparis, abone, bagis, =aktar, para aktar, hesaba aktar, bakiye aktar, havale, ' +
    'yatir, para cek, para gonder, =sat, hisse sat, hemen sat, simdi sat, rezerv, kirala, yenile, bahsis, ' +
    'teklif ver, ucretsiz dene, bozdur, sepeti onayla, sepete git, iade., para ekle, abonelik',
  // Russian, Bulgarian
  'оплат, плат, купи, купл, покуп, заказ, поръч, пожертв, дари, перевод, перевест, превод, снять, теглен, пополн, ' +
    'инвест, продать, продай, продав, ставк, заброниров, брониров, резерв, аренд, наеми, продл, чаев, абонир, ' +
    'бакшиш, подписк, внести, возврат ден, вернуть деньги, добавить деньги',
  // Serbian and others in Cyrillic
  'плати, уплати, наручи, претплат, донирај, пренеси, резервиши, изнајми',
  // Ukrainian
  'спла, куп, придб, замов, пожертв, переказ, зняти, попов, інвест, прода, заброн, бронюв, оренд, продовж, чайов, ' +
    'поновити, передплат, повернення кош, поповн',
  // Swedish, Danish, Norwegian
  'betala, betal., betalning, betaling, kop., kopa., kob., kobe., kjop, bestall, bestil, prenumer, abonner, ' +
    'donera, doner., doner, skank, overfor, ta ut, haev., haeve, satt in, indbetal, innbetal, invester, salj., ' +
    'salja., saelg, selg, bud., byd., boka., bok., bestill, reserver, hyr., hyra., lej., leje., lei., leie., ' +
    'fornya, forny, los in, indlos, innlos, dricks, drikkepenge, tips., prova gratis, prov gratis, prov fritt, ' +
    'til kassen, kassan, bidrag, debiter, bidra., lagg till pengar',
  // Finnish
  'maksa, maksu, osta., ostaa, osto, tilaa., tilaus, lahjoita, siirra, nosta., talleta, sijoita, myy., myyda, ' +
    'varaa, varaus, vuokraa, lunasta, tippi, kassalle, kokeile ilmaiseksi, uudista, palauta rahat, lisaa rahaa',
  // Czech, Slovak
  'zaplat, platb, platit, koup, kupit, kup., objedn, predplat, daruj, darov, prevod, prevest, previest, investov, ' +
    'prodat, prodej, predat, rezerv, pronaj, prenaj, spropit, prepit, vyzkouset zdarma, vyskusat zadarmo, pokladn, ' +
    'nakup, odebirat, odoberat, plateny odber, prispet, prispiet, prispev, vyber hotovosti, pridat penize',
  // Hungarian
  'fizet, vasar, megvesz, megvasar, vetel, rendel, megrendel, elofizet, adomany, atutal, utalas, utal., befizet, ' +
    'befektet, elad., eladas, licit, foglal, lefoglal, berel, megujit, bevalt, borraval, penztar, ingyenes proba, ' +
    'feliratkoz, penzfelv, visszaterit, penz hozza',
  // Romanian
  'plata., plati, platest, platiti, cumpar, achizi, comanda, comenzi, aboneaz, abonar, abonat, doneaz, donati, ' +
    'retrag, depune, depoz, investest, vinde, liciteaz, rezerv, inchiri, reinno, reincarc, bacsis, ' +
    'incearca gratuit, abonament, contribui, adaugati bani, rambursa',
  // Greek
  'πληρω, αγορ, παραγγ, συνδρομ, δωρε, μεταφορ, αναληψ, καταθε, επενδ, πωλησ, πουλ, προσφορ, κρατησ, ενοικ, ' +
    'ανανεωσ, εξαργ, φιλοδωρ, ταμειο, δοκιμ, επιστροφη χρημ, προσθηκη χρημ, νοικια',
  // Indonesian, Malay
  'bayar, beli., pembeli, membeli, =pesan, pesan sekarang, pesan tiket, pesan kamar, pesan antar, pesan ini, ' +
    'tempah, langgan, donasi, derma, tarik., setor, labur, jual, tawar, sewa, perpanjang, perbaharui, tukar, ' +
    'isi ulang, tambah nilai, coba gratis, cuba percuma, kasir, tambah uang, tambah wang, kembalikan uang, ' +
    'pelunas, lunasi, berlanggan',
  // Vietnamese
  'thanh toan, mua., dat hang, dat mua, dang ky, quyen gop, chuyen khoan, chuyen tien, rut tien, nap tien, dau tu, ' +
    'dat cho, dat phong, dat ve, thue., gia han, tien boa, dung thu, dong gop, tra tien, hoan tien, them tien',
  // Croatian, Slovenian
  'plati, placaj, placil, placan, placat, kupi, narudz, naruc, naroc, narocil, pretplat, donira, daruj, prijenos, ' +
    'nakaz, uplat, isplat, =ulozi, ulozi novac, ulozi sada, ulozi sredstva, prodaj, rezervir, iznajm, najmi, ' +
    'obnovi, unovci, napojnic, isprobaj, preizkusi, blagajn, kupovin, kupnj, naplat, nakup, dvigni., dodaj novac, ' +
    'povrat novca',
  // Chinese
  '支付, 付款, 付费, 付費, 购买, 購買, 買, 买, 购物车结算, 订单, 訂單, 下单, 下單, 订购, 訂購, 订阅, 訂閱, 预订, 預訂, 預約, 预约, 捐, 转账, 轉帳, 轉賬, 汇款, 匯款, 提现, ' +
    '提現, 提款, 充值, 儲值, 加值, 存款, 投资, 投資, 出售, 卖, 賣, 竞价, 競標, 出价, 出價, 续费, 續費, 续订, 續訂, 兑换, 兌換, 打赏, 打賞, 小费, 小費, 结账, 結帳, 結賬, ' +
    '结算, 結算, 租, 试用, 試用, 红包, 紅包, 赞助, 贊助, 退款, 还款, 還款, 消费, 消費, 续期, 續期, 訂閲, 收款, 請款, 请款, 添加資金',
  // Japanese
  '支払, 購入, 買, 注文, 申し込, 申込, 購読, サブスク, 登録, 寄付, 振込, 振り込, 送金, 出金, 引き出, 入金, 投資, 売却, 売る, 入札, 予約, レンタル, 引き換え, 交換, チャージ, ' +
    'チップ, 決済, 会計, レジ, 課金, お試し, 試用, トライアル, 返金, チェックアウト, 請求, 定期購入, 有料',
  // Korean
  '결제, 지불, 구매, 구입, 주문, 구독, 신청, 기부, 후원, 송금, 이체, 출금, 인출, 입금, 충전, 투자, 판매, 입찰, 예약, 예매, 대여, 임대, 갱신, 교환, 환불, 체험, 청구, ' +
    '돈 추가, 유료',
  // Arabic, Hebrew
  'دفع, ادفع, شراء, اشتر, الشراء, طلب, اطلب, اشتراك, اشترك, تبرع, تحويل, سحب, إيداع, استثمار, بيع, مزايدة, حجز, ' +
    'احجز, استئجار, تجديد, استرداد, شحن, إكرامية, تجربة مجانية, تحصيل, إضافة مال, سداد',
  'שלם, תשלום, לתשלום, קנה, קניי, קנייה, רכיש, רכוש, מנוי, תרום, תרומ, משוך, משיכ, הפקד, השקע, מכור, מכיר, ' +
    'הצעת מחיר, שריין, השכר, חידוש, מימוש, טעינה, טיפ, קופה, ניסיון, מינוי, קנות, רכישה, תשלומ, החזר כספי, ' +
    'הוספת כסף',
  // Hindi, Thai
  'भुगतान, पेमेंट, पे करें, ख़रीद, खरीद, ऑर्डर, सदस्यता, सब्सक्राइब, दान, ट्रांसफ़र, स्थानांतर, निकाल, निवेश, बेच, ' +
    'बोली, =बुक, बुक करें, बुक कर, आरक्ष, किराए, नवीनी, रीचार्ज, आज़मा, चेकआउट, सब्सक्रिप्शन, पैसे जोड़, धनवापसी, ' +
    'रिडीम',
  'จ่าย, ชำระ, ซื้อ, สั่ง, สมัคร, บริจาค, โอน, ถอน, ฝาก, ลงทุน, ขาย, ประมูล, จอง, เช่า, ต่ออายุ, แลก, เติมเงิน, ' +
    'ทิป, ทดลองใช้, ต่อเวลา, เพิ่มเงิน, คืนเงิน',
]

// What the label of a field for a secret says. Typing next to one always asks.
const secret = [
  'password, passcode, passphrase, passwd, passkey, pin., pin code, otp., cvv, cvc, csc., security code, ' +
    'verification code, access code, login code, confirmation code, authentication code, sms code, digit code, ' +
    'enter code, enter the code, enter your code, enter a code, code we sent, code sent, code from your, the code we, ' +
    'one time, card number, credit card, debit card, iban., api key, ' +
    'apikey, access key, secret., secrets., secreto., secreta., secrete., token., tokens., credential, ' +
    'private key, seed phrase, recovery, backup code, 2fa, mfa., two factor, two step, ssn., social security, ' +
    'passport, account number, routing number, sort code',
  'contrasen, contraseny, clave., claves., codigo de, codi de, tarjeta, targeta, credencial, numero de cuenta, ' +
    'codigo., codi., contrasefia',
  'senha, palavra passe, palavra chave, cartao, chave., chaves., cpf., frase secreta, numero da conta, codigo de, ' +
    'codigo pin, o codigo, codigo enviado, codigo que, codigo recebido, seu codigo',
  'mot de passe, mots de passe, code de, code secret, carte bancaire, carte de credit, numero de carte, ' +
    'identifiant., cle., nip., code d acces, code de securite, le code, votre code, code recu, code envoye, code a 6, code a six',
  'passwort, kennwort, geheim, tan., zugangsdat, kartennummer, kreditkart, sicherheitscode, bestatigungscode, ' +
    'schlussel, kontonummer, code ein, den code, deinen code, ihren code, stelligen code, stelliger code, codes ein',
  'codice, carta di credito, numero della carta, numero di carta, credenzial, chiave, parola d ordine, numero carta',
  'wachtwoord, toegangscode, kaartnummer, creditcard, beveiligingscode, verificatiecode, sleutel, inloggegevens, ' +
    'voer de code, vul de code, code invoeren, je code, uw code, cijferige code',
  'haslo, hasla, haslem, hasto, kod., kodu., numer karty, karta kredytowa, karty kredytowej, klucz, karta platnicz',
  'sifre, parola, kart numara, anahtar, kredi kart',
  'парол, код., кода., кодов, пин., номер карт, банковск, ключ, секрет, лозинк, кредитн, платежн карт',
  'losenord, losenkod, adgangskode, passord, kortnummer, kreditkort, sakerhetskod, sikkerhedskode, sikkerhetskode, ' +
    'nyckel, nogle., nokkel, hemlig, kode., koden., tilgangskode, verifieringskod, verifiseringskode, kredittkort, ' +
    'bekraftelsekod, bekraeftelseskode',
  'salasana, paasykood, kortin numero, luottokort, avain, tunnusluk, vahvistuskoodi, turvakoodi, suojakoodi, paasyk',
  'hesl, kod., cislo karty, kreditni kart, klic, kluc., tajn, pristupov, platebni kart, platobna kart, ' +
    'kreditna kart, overovaci kod',
  'jelszo, jelkod, kod., kartyaszam, bankkartya, kulcs, titk, ellenorzokod, ellenorzo kod, hitelkarty',
  'parol, cod., codul, numar card, numarul cardului, cheie, cheia de, cheia secret, cheie de, =cheie, =cheia, ' +
    'card de credit, codul de',
  'κωδικ, συνθηματ, καρτασ, πιστωτικ, κλειδ, μυστικ, διαπιστευτ',
  'kata sandi, sandi., kata laluan, laluan, kode., nomor kartu, nombor kad, kartu kredit, kad kredit, rahasia, ' +
    'rahsia',
  'mat khau, ma pin, ma xac, ma bao mat, so the, the tin dung, bi mat, mat ma',
  'lozink, zapork, sifr, geslo, gesla, broj kartice, kreditna kart, kljuc, tajn, skrivn, kodo., koda., ' +
    'koda za dostop, varnostna koda, stevilka kartic',
  '密码, 密碼, 口令, 验证码, 驗證碼, 校验码, 安全码, 安全碼, 動態碼, 动态码, 令牌, 密钥, 密鑰, 金鑰, 私钥, 私鑰, 卡号, 卡號, 信用卡, 银行卡, 銀行卡, 身份证, 身分證, 助记词, ' +
    '助記詞, 凭证, 憑證, 通行密钥, pin码, pin碼',
  'パスワード, パスコード, パスキー, 暗証, 認証コード, 確認コード, セキュリティコード, カード番号, クレジットカード, トークン, シークレット, 秘密, 秘密鍵',
  '비밀번호, 암호, 암호키, 인증번호, 인증 코드, 보안 코드, 카드 번호, 카드번호, 신용카드, 토큰, 비밀, 패스키',
  'كلمة المرور, كلمة السر, رمز, رقم البطاقة, بطاقة, مفتاح, سري',
  'סיסמ, קוד, כרטיס אשראי, כרטיס האשראי, מספר כרטיס, מספר הכרטיס, פרטי כרטיס, כרטיס חיוב, מפתח, סוד',
  'पासवर्ड, पासकोड, कोड, पिन, कार्ड, कुंजी, गुप्त',
  'รหัส, หมายเลขบัตร, บัตรเครดิต, กุญแจ, ความลับ',
]

// Getting into an account. The reason is the same as for a password.
const account = [
  'sign in, signin, log in, login., log on, logon, sign up, signup, register., create account, unlock, ' +
    'authenticat, keychain, vault., wallet., touch id, face id, fingerprint, biometric',
  'inicia sesion, iniciar sesion, inicia sessio, iniciar la sesion, acceder, accede., registrarse, registrate, ' +
    'registra t, desbloque, inici de sessio, inicio de sesion, crear cuenta, crear una cuenta, crea una cuenta, ' +
    'crea un compte, inicia la sessio, iniciar sessio',
  'iniciar sessao, entrar., =entre, entre na sua, entre na conta, entre com, fazer login, cadastr, criar conta, ' +
    'inicie uma sessao, inicie a sessao, inicio de sessao, destranc, desproteg, criar uma conta',
  'se connecter, connexion, identifiez, s identifier, s inscrire, inscrivez, inscription, deverrouill, ' +
    'creer un compte, ouvrir une session, ouvrir la session, ouverture de session, authentifi, creer mon compte',
  'anmeld, einlogg, registrier, entsperr, schlusselbund, konto erstellen, account erstell, schutz aufheb, ' +
    'aufschliess, authentifiz, benutzerkonto',
  'accedi, accesso, registrati, iscriv, sblocc, portachiavi, crea account, crea un account',
  'inloggen, aanmeld, registreer, ontgrendel, sleutelhanger, maak account, maak een account, account aanmak, ' +
    'authenticeer, log in',
  'zaloguj, logowan, zarejestr, odblok, zapisz sie, utworz konto, uwierzyteln, zaloz konto',
  'oturum ac, giris yap, giris., kaydol, uye ol, kilidi ac, hesabi yarat, hesap olustur, kimlik dogrula, ' +
    'kimligi dogrula',
  'войти, вход., входа., вписа, влез, авториз, регистр, зарегистр, разблок, отключи, увійти, вхід., реєстр, ' +
    'зареєстр, розблок, пријав, создать учетн, создание учетн, создать аккаунт, отпереть, аутентиф, ввійти, ' +
    'створити запис, створити обл, відімкн, автентиф',
  'logga in, log ind, logg inn, logg pa, registrer, las upp, las op, opret konto, skapa konto, nokkelring, ' +
    'inloggning, autentiser, palogging, opprett konto',
  'kirjaudu, rekisteroidy, avaa lukitus, luo tili, avainnippu, kirjaa sisaan, todenn, todentam, uloskirj',
  'prihlas, registr, odemkn, odomkn, vytvorit ucet, klicenk, autentif, overit totoz',
  'bejelentkez, belep, regisztr, feloldas, kulcskarika, jelentkezzen be, fiok letrehoz, zar kinyit, hitelesit',
  'autentific, inregistr, debloc, intra in cont, creeaza cont, creati un cont, creeaza un cont, descuia, ' +
    'conectati va',
  'εισοδο, εγγραφη, εγγραφειτε, ξεκλειδ, συνδεθειτε, δημιουργια λογαρ, ελεγχος ταυτοτ, ταυτοποι',
  '=masuk, masuk ke, masuk dengan, masuk sekarang, log masuk, =daftar, daftar akun, daftar sekarang, ' +
    'daftar dengan, daftar gratis, buka kunci, rantai kunci, buat akun, cipta akaun, autentik, pengesahan, ' +
    'daftar masuk',
  'dang nhap, mo khoa, tao tai khoan, xac thuc',
  'prijav, registrir, otkljuc, odklen, izradi racun, napravi racun, ustvari racun, ustvarite racun, vpis, ' +
    'preverjanje prist, odklep',
  '登录, 登入, 登錄, 注册, 註冊, 解锁, 解鎖, 钥匙串, 鑰匙圈, 指纹, 指紋, 创建账户, 创建帐户, 创建账号, 建立帳, 開鎖, 开锁, 认证, 認證, 身份验证',
  'ログイン, サインイン, サインアップ, 新規登録, ロック解除, キーチェーン, アカウント作成, アカウントを作成, 解錠, 認証, ロックを解除',
  '로그인, 가입, 잠금 해제, 키체인, 계정 생성, 계정 만들기, 잠금장치, 인증',
  'تسجيل الدخول, دخول, تسجيل, فتح القفل, إنشاء حساب, مصادقة, فتح قفل, إلغاء القفل',
  'כניס, היכנס, הירשם, הרשמ, ביטול נעילה, יצירת חשבון, ביטול הנעילה, אימות, התחבר',
  'लॉगिन, लॉग इन, साइन इन, साइन अप, रजिस्टर, पंजीकर, अनलॉक, खाता बना, प्रमाणित, सत्याप',
  'เข้าสู่ระบบ, ลงชื่อเข้า, ลงทะเบียน, ปลดล็อ, พวงกุญแจ, สร้างบัญชี, ตรวจสอบสิทธิ์, เปิดล็อค',
]

const confirm = [
  // English
  'ok., okay, yes., =no, confirm, continue, continua, proceed, next., done., finish, finali, complete., accept, ' +
    'agree, allow, approv, authori, grant., install., installi, installe, installa, installo, get., run., execut, ' +
    'apply., go., enabl, disabl, trust., log out, sign out, log off, logout, signout, logoff, restart, reboot, ' +
    'shut down, shutdown, power off, turn off, turn on, switch off, switch on, update., updating, upgrad, activat, ' +
    'verify., force., end call, end meeting, end task, end session, end process, end for all, end now, hang up, ' +
    'kill., declin, reject, deny., sign., anyway., i understand, i am sure, i m sure, start recording, ' +
    'start meeting, start streaming, start call, start live, start now, start session, =record, =schedule, ' +
    'download., claim.',
  // Spanish, Catalan
  '=si, siguiente, seguent, acept, d acord, de acuerdo, permit, permet, autoriz, autoritz, aprob, aprov, conced, ' +
    'ejecut, executa, aplicar., aplica., activar., activa., habilit, confiar., confia., cerrar sesion, ' +
    'tanca la sessio, reinici, apagar, apaga., actualiz, actualitz, terminar, termina., listo., hecho., =fet, ' +
    'finaliz, finalitz, obtener, obten., descarg, baixa., rechaz, rebutja, denegar, denega, firmar., firma aqui, ' +
    'firme aqui, de todos modos, =ir, verifi, ves hi, amplia., forca la, forcament, forzar, desactivar, ' +
    'desactiva., confianca., omogoci, instalar, instala., instale., instal la, instal lar, completad',
  // Portuguese
  'sim., proximo., proxima., seguinte., avancar, prosseguir, prossiga, aceit, concord, ativar., ative., ativa., ' +
    'execut, aplique., sair., saia., terminar sessao, encerr, deslig, atualiz, conclu, pronto., feito., obter., ' +
    'baixar, baixe., descarreg, recus, rejeit, negar., mesmo assim, =nao, forcar., confianca., confiar, instalar, ' +
    'instale.',
  // French
  'oui., =non, suivant., suivante., accept, d accord, autoris, autorisez, permett, approuv, accorder, appliqu, ' +
    'activer., activez, faire confiance, se fier, deconnect, deconnex, redemarr, eteind, arret, mettre a jour, ' +
    'mise a jour, terminer, terminez, =termine, valider, validez, finir., obtenir, telecharg, refus, rejet, ' +
    'signer., quand meme, tout de meme, =aller, mettre a niveau, mise a niveau, poursuiv, forcer, ' +
    'fermer la session, verrouill, desactiv, accorde',
  // German
  'ja., =nein, bestatig, weiter., weitermachen, fortfahr, fortsetz, nachste, nachster, annehm, akzept, zustimm, ' +
    'einverstanden, erlaub, zulass, gestatt, genehmig, gewahr, ausfuhr, anwend, ubernehm, aktivier, vertrau, ' +
    'abmeld, neu starten, neustart, herunterfahr, ausschalt, einschalt, aktualisier, fertig, abschliess, laden., ' +
    'herunterlad, ablehn, verweiger, unterschreib, signier, trotzdem, =los, jetzt starten, uberpruf, erledigt, ' +
    'sofort beenden, deaktivier, gewahren',
  // Italian
  'conferm, avanti., successiv, procedi, accett, d accordo, consent, permetti, autorizz, approv, conced, esegu, ' +
    'applica., attiva., attivar, abilit, autentic, fidati, esci., disconnett, riavvi, spegn, aggiorn, =fine, ' +
    'fatto., =completa, =completo, completare, completa il, completa l, ottieni, scaric, rifiut, nega., comunque, ' +
    '=vai, uscita forz, attendibil, forza., installa, disabilit, completato., completata.',
  // Dutch
  '=nee, bevestig, ga door, doorga, ga verder, verder., volgende, accepteer, akkoord, sta toe, toestaan, ' +
    'toegang geven, goedkeur, keur goed, verleen, uitvoer, voer uit, pas toe, toepass, schakel in, schakel uit, ' +
    'inschakel, uitschakel, activeer, vertrouw, log uit, uitlogg, herstart, opnieuw opstarten, start opnieuw, ' +
    'zet uit, werk bij, bijwerk, gereed., klaar., voltooi, weiger, wijs af, afwijz, teken., toch., sta altijd toe, ' +
    'altijd toestaan, machtig, werk nu bij, forceer, stop deling, verleng toegang, tekenen.',
  // Polish
  '=tak, =nie, potwierdz, kontynuuj, dalej., nastepn, zaakcept, akcept, zgadzam, zgoda, zgoda., zgode., zgody., ' +
    'zezwol, zezwalaj, pozwol, zatwierdz, przyznaj, zainstal, instaluj, instalow, instalov, instalacj, uruchom, ' +
    'wykonaj, zastosuj, wlacz, wylacz, aktywuj, zaufaj, wylog, zaktualiz, aktualiz, uaktualni, gotowe., zakoncz, ' +
    'pobierz, odmow, podpisz, mimo to, zweryfik, =sprawdz, przyjmij, odbierz., pozwalaj, autoryz, =idz, ufaj, ' +
    'wymus, dezaktyw',
  // Turkish
  'evet., =hayir, onay, tamam, devam, =ileri, sonraki, kabul, izin ver, yetki, kur., yukle, calistir, uygula., ' +
    'etkinlestir, guven., oturumu kapat, cikis, yeniden baslat, guncelle, yukselt, bitti., bitir., indir., ' +
    'indirin., reddet, imzala, yine de, kapat ve, =git, =al, dogrula, surdur, sistemi kapat, ilerle., zorla, ' +
    'yeniden basla, onayla, devre disi',
  // Russian, Bulgarian
  'да., =нет, =не, подтверд, потвърд, продолж, продълж, далее, напред, следующ, следващ, принять, приним, приема, ' +
    'приеми, соглас, съглас, разреш, позволи, одобр, предостав, установ, инстал, запуст, стартир, выполн, изпълн, ' +
    'примен, прилож., приложи, включ, активир, выключ, изключ, доверя, довер, выйти, выход, изход, излез, ' +
    'перезагр, перезапус, рестарт, заверш, заврш, обнов, актуализ, готово, скачать, изтегл, отклон, отхвърл, ' +
    'отказ, все равно, въпреки това, получить, получи, разбирам, ок., провер, вперед., закрыть доступ, ' +
    'не делиться, выкл., активац, =перейти, авторизов, продлить доступ, подтверж, потвърж',
  // Serbian and others in Cyrillic
  'потврди, у реду, настави, следећ, прихвати, дозволи, инсталирај, покрени, примени, укључи, искључи, одјави, ' +
    'ажурирај, преузми, одбиј, важи',
  // Ukrainian
  'так., =ні, підтверд, далі, наступн, прийня, прийм, погодж, дозвол, схвал, встанов, викона, застос, увімкн, ' +
    'вмикн, довір, вийти, вихід, перезаван, онов, готово, відхил, відмов, все одно, гаразд, отримати, перевір, ' +
    'закінч, інстал, =перейти, перезап, активув, припинити, викач, ок., продовж, авторизув, підтвердж',
  // Swedish, Danish, Norwegian
  '=nej, =nei, bekraft, bekraeft, bekreft, fortsatt, fortsaet, fortsett, nasta., naeste., neste., accepter, ' +
    'godkann, godkend, godkjenn, godta, tillat, tillad, bevilj, installer, kor., kjor, utfor., utfora., utfores, ' +
    'udfor., udfores, verkstall, anvand., anvend, bruk., tillampa, aktiver, lita pa, stol pa, logga ut, log ud, ' +
    'logg ut, logg av, starta om, genstart, start pa nytt, start om, stang av, luk ned, sla av, sla fra, sla till, ' +
    'sla pa, uppdater, opdater, oppdater, klar., faerdig, ferdig, slutfor, fullfor, fuldfor, hamta, hent., avvisa, ' +
    'avvis, afvis, neka., nekt., signer, underskriv, anda., alligevel, likevel, avsluta, last ned, laste ned, ' +
    'ladda ner, ladda ned, =kor, =ga, verific, kontroller., ta emot, ta imot, enig., auktoriser, uppgrader, ' +
    'opgrader, oppgrader, stoppa delning, stopp deling, stop deling, tvangs, tving, omstart, slas av, slas fra, ' +
    'sluk., afslut, avslutt, sla til',
  // Finnish
  'kylla, =ei, vahvista, jatka, seuraava, hyvaksy, salli, myonna, asenna, suorita, kayta., ota kaytto, aktivoi, ' +
    'luota, kaynnista, sammuta, paivita, valmis, lopeta, nouda, hanki, allekirjoita, silti, siirry, kaynnis, ' +
    'tarkista., valtuuta, paivitys, aloita alusta, laita pois, pois paalta, pakota, ota pois kaytosta, ok.',
  // Czech, Slovak
  'ano., =ne, potvrd, pokrac, =dalsi, dalsi krok, dalej, prijmout, prijat, prijmi., souhlas, suhlas, povol, ' +
    'schval, udel, spust, proved, vykona, pouzit, pouzi, zapn, vypn, duver, dover, odhlas, aktualiz, hotovo, ' +
    'dokonc, stahn, stiahn, odmit, odmiet, zamit, podepis, podpis, presto., napriek, ziskat, overit, overeni, ' +
    'overen, overi., dale., nainstal, aktivov, vynut, stahov, stazen, v poradku, v poriadku, =prejst, =prejit, ' +
    'autoriz, deaktiv, zakaza, jako dalsi, dalsia., =dalsie, instalac',
  // Hungarian
  'igen., =nem, megerosit, folytat, tovabb., tovabblep, kovetkezo, elfogad, egyetert, engedely, jovahagy, telepit, ' +
    'futtat, vegrehajt, alkalmaz., alkalmazasa, bekapcsol, kikapcsol, aktival, megbiz, kijelentkez, kilep, ' +
    'ujraind, leallit, frissit, kesz., befejez, letolt, elutasit, megtagad, alair, megis, rendben, beszerez, ' +
    'letoltes, ellenorz, ugras., alkalmazas., hozzaferes ig, kenyszer, deaktiv, engedelyez',
  // Romanian
  '=da, =nu, urmator, urmatoarea, de acord, permite, aproba, acorda, ruleaz, aplica., aplicati., aplicare, ' +
    'activeaz, incredere, deconect, reporn, inchide computer, opri., oprest, actualiz, gata., finaliz, descarc, ' +
    'refuz, resping, semneaz, oricum, obtin, continua, continuati., iesiti, iesire., inainte., urmatoar, permise, ' +
    'permiteti, rulati, =accesati, opriti, oprire, activare., activati, dezactivati, inchidere fort, fortat, ' +
    'instalati, acceptati, acceptare',
  // Greek
  'ναι., =οχι, επιβεβ, συνεχ, επομεν, αποδοχ, αποδεχ, συμφων, επιτρεπ, επιτρεψ, να επιτρ, εγκρισ, παραχ, εγκαταστ, ' +
    'εκτελεσ, εφαρμογη., ενεργοπ, εμπιστ, εξοδο, επανεκκιν, τερματ, ενημερ, αναβαθμ, τελοσ, ολοκλ, ληψη, αρνησ, ' +
    'υπογραφ, υπογραψ, ενταξει, ουτως, αποκτησ, μεταβαση, οκ., επαληθ, εξουσιοδ, διακοπη κοιν, επιβολη, επανεκ, ' +
    'εγκρινω, συμφωνω, αποδεχομαι',
  // Indonesian, Malay
  '=ya, ya saya, ya lanjut, ya setuju, =tidak, konfirmasi, sahkan, pasti., =lanjut, lanjutkan, teruskan, berikut, ' +
    'seterusnya, terima, setuju, izin, benarkan, lulus, instal., instalkan, pasang, jalankan, laksana, terapkan, ' +
    'gunakan, guna., aktif, hidupkan, percaya, keluar, mulai ulang, mula semula, mulakan semula, matikan, ' +
    'perbarui, kemas kini, naik taraf, selesai, unduh, muat turun, tolak, tanda tangan, tandatangan, tetap., oke, ' +
    'dapatkan, verifik, pembaruan, tingkatkan, mati., kepercayaan, tutup paksa, membenarkan, dayakan, nyahdaya, ' +
    'henti., dimatikan, izinkan, tidak izinkan, paksa',
  // Vietnamese
  '=co, =khong, xac nhan, tiep tuc, tiep., tiep theo, ke tiep, chap nhan, dong y, cho phep, phe duyet, cap quyen, ' +
    'cai dat, chay., thuc hien, ap dung, bat., kich hoat, tin cay, dang xuat, khoi dong lai, tat may, cap nhat, ' +
    'nang cap, xong, hoan tat, tai xuong, tai ve, tu choi, ky ten, van tiep tuc, =nhan, nhan ngay, nhan loi moi, ' +
    'xac minh, ket thuc, chap thuan, cap phep, =di, =tat, tat nguon, tat thiet bi, tien hanh, thi hanh, =ko, buoc.',
  // Croatian, Slovenian
  '=da, potvrdi, potrdi, nastavi., nastavite., nastaviti., nadaljuj, sljedec, naslednj, prihvati, sprejmi, ' +
    'slazem se, strinjam, dopusti, dozvoli, dovoli, odobri, odobr, instalira, namesti, pokreni, zazeni, izvrsi, ' +
    'izvedi, primijeni, uporabi, ukljuci, vklopi, omoguci, iskljuci, izklopi, onemoguc, vjeruj, zaupaj, odjav, ' +
    'ponovno pokreni, znova zazeni, ugasi, azurir, posodobi, nadogradi, nadgradi, gotovo, dovrsi, koncan, zavrsi, ' +
    'preuzmi, odbij, zavrni, potpisi, podpisi, svejedno, vseeno, u redu, v redu, dobi., provjeri, dalje., iduc, ' +
    '=kraj, ovlasti, aktivir, aktivac, prekini dijelj, prestani dijel, pouzdan, prisiln, preveri, preverjanj, ' +
    'nadaljev, naprej., koncaj, soglas, pooblast, =pojdi, uveljavi, nadgrad, vnovicni, ponovni zagon, zaustav, ' +
    'onemogoc, ustavi deljenj, zaupanj, izpis, prenos., slazem, vazi.',
  // Chinese
  '确定, 確定, 确认, 確認, =是, =否, 是的, =好, 继续, 繼續, 下一步, 完成, 接受, 同意, 允许, 允許, 批准, 核准, 授权, 授權, 授予, 安装, 安裝, 运行, 運行, 執行, 执行, ' +
    '=应用, 应用更改, 应用到, 应用设置, 立即应用, 套用, 启用, 啟用, 啟動, 激活, 开启, 打开并, 信任, 登出, 重启, 重新启动, 重新啟動, 重新開機, 關機, 关机, 更新, 升级, 升級, ' +
    '获取, 取得, 下载, 下載, 拒绝, 拒絕, 签名, 簽名, 签署, 簽署, 仍然, 仍要, 强制, 強制, 结束, 結束, 知道了, 验证, 驗證, 接听, 接聽, 停止共享, 关闭并, 停止分享, 切断, 立即, ' +
    '同意并',
  // Japanese
  'はい, いいえ, 確認, 確定, 続ける, 続行, 続き, 次へ, 次に, 進む, 完了, 終了, 同意, 承諾, 承認, 許可, 受け入れ, 受け取る, 受諾, 認める, インストール, 実行, 適用, 有効, ' +
    'オンにする, オフにする, 入にする, 切にする, 信頼, ログアウト, サインアウト, 再起動, システム終了, シャットダウン, アップデート, 更新, アップグレード, 入手, ダウンロード, 拒否, 署名, ' +
    '強制, =了解, 了解しました, 開始, 受領, 応答, オフに変更, アクティベート, 検証, 認証, 許諾, 次の手順, 開始する, 停止する',
  // Korean
  '확인, 승인, 계속, 다음, 완료, 동의, 수락, 허용, 허가, 권한, 설치, 실행, 적용, 활성, 켜기, 켜짐, 끄기, 신뢰, 로그아웃, 재시동, 재시작, 다시 시작, 종료, 업데이트, 업그레이드, ' +
    '받기, 다운로드, 거부, 거절, 서명, 강제, =예, 아니요, 아니오, =네, 시작하기, 마침, 인증, 인가, 끝내기, 중지하기, 검증',
  // Arabic, Hebrew
  'موافق, نعم, =لا, تأكيد, تأكد, متابعة, استمرار, التالي, قبول, اقبل, سماح, اسمح, تفويض, منح, تثبيت, تشغيل, تنفيذ, ' +
    '=تطبيق, تطبيق التغييرات, تطبيق الآن, تطبيق على, تفعيل, تمكين, تنشيط, ثقة, وثوق, الخروج, خروج, إعادة التشغيل, ' +
    'إيقاف, تحديث, ترقية, =تم, إنهاء, تنزيل, رفض, توقيع, على أي حال, الحصول, حسنا, تحقق, =جيد, أوافق, تخويل, ' +
    'أطفئت, المتابعة, بدء الآن, اعتماد',
  'אישור, אשר, =כן, =לא, המשך, הבא, קבל, מסכימ, הסכמ, =אפשר, אפשר גישה, אפשר תמיד, אפשר פעם, התר, הענק, התקן, ' +
    'התקנ, הפעל, הרץ, בצע, החל, תן אמון, צא, יציאה, התנתק, כבה, כיבוי, עדכן, עדכון, שדרג, סיום, סיימ, הורד, דחה, ' +
    'סרב, חתום, בכל זאת, קבלת, מסכים, =בסדר, בוצע, הרשאה, אמון, ביצוע, התקין, השבתה, להמשיך, לאשר, לאפשר',
  // Hindi, Thai
  'ठीक, हाँ, हां, नहीं, पुष्टि, जारी, आगे, अगला, स्वीकार, सहमत, अनुमति, अधिकृत, प्रदान, इंस्टॉल, चलाएँ, चलाएं, रन, ' +
    'लागू, सक्षम, चालू, विश्वास, लॉग आउट, लॉगआउट, साइन आउट, रीस्टार्ट, पुनः, शट डाउन, अपडेट, अपग्रेड, पूर्ण, ' +
    'हो गया, डाउनलोड, अस्वीकार, हस्ताक्षर, फिर भी, प्राप्त, समाप्त, अनुमोदित, =जाएँ, सक्रिय, भरोसा, एक्सिक्यूट, ' +
    'सत्याप, बलपूर्वक',
  'ตกลง, ใช่, ยืนยัน, ดำเนินการ, ถัดไป, ต่อไป, ยอมรับ, อนุญาต, อนุมัติ, ติดตั้ง, เรียกใช้, นำไปใช้, =ใช้, ' +
    'ใช้การเปลี่ยนแปลง, เปิดใช้, เชื่อถือ, ออกจากระบบ, รีสตาร์ท, เริ่มใหม่, เริ่มระบบ, ปิดเครื่อง, อัปเดต, อัพเดท, ' +
    'อัปเกรด, อัพเกรด, เสร็จ, ดาวน์โหลด, =รับ, ตอบรับ, ปฏิเสธ, ลงนาม, ลายเซ็น, ลงชื่อออก, ตรวจสอบ, โอเค, =ไม่, ' +
    'เริ่มการทำงาน, บังคับ, ปฏิบัติการ, ปิดใช้งาน, เสร็จสิ้น, ยินยอม, ปรับใช้',
]

// The first group with a match gives the reason that the card shows.
export const words = { delete: remove, pay, send, secret, account, confirm }

// Names with one of the words above that open nothing but information.
export const plain = 'get info, get help, get directions'

// "Cancel" alone is harmless. "Cancel subscription" is not.
export const cancel =
  'cancel, cancelar, cancela, cancele, cancel·la, anular, annuler, annulez, abbrechen, annulla, annuleer, annuleren, ' +
  'anuluj, iptal, отменить, отмена, отказ от, скасувати, avbryt, annuller, peruuta, zrusit, megse, anuleaza, ακυρωση, ' +
  'batalkan, batal, huy, odustani, otkazi, preklici, отказ'

// How a dialog asks before something that cannot be taken back.
export const warnings = [
  'are you sure, cannot be undone, can t be undone, cant be undone, can not be undone, permanently, irreversibl, ' +
    'will be lost, will be deleted, will be removed, will be erased, lose your changes, lose unsaved, no going back',
  'esta seguro, estas seguro, seguro que, no se puede deshacer, no se podra deshacer, permanentemente, se perder, ' +
    'segur que, no es pot desfer',
  'tem certeza, tem a certeza, nao pode ser desfeit, nao podera ser desfeit, serao perdid, sera perdid, definitivamente',
  'etes vous sur, etes vous certain, voulez vous vraiment, seront perdu, sera perdu, definitivement, irrevocable',
  'sind sie sicher, bist du sicher, wirklich, nicht ruckgangig, nicht widerrufen, unwiderruflich, dauerhaft, geht verloren, ' +
    'gehen verloren, endgultig',
  'sei sicuro, vuoi davvero, vuoi veramente, sicuro di voler, non puo essere annullat, definitivamente, andranno pers, irreversibil',
  'weet je zeker, weet u zeker, niet ongedaan, permanent, gaat verloren, gaan verloren, definitief',
  'czy na pewno, na pewno chcesz, nie mozna cofnac, tej operacji nie, trwale, zostana utracone, nieodwracaln',
  'emin misin, geri alinamaz, kalici olarak, kaybolacak',
  'вы уверены, уверены что, действительно хотите, нельзя отменить, невозможно отменить, безвозвратно, навсегда, ' +
    'будут потеряны, сигурни ли сте, не може да бъде отменен',
  'ви впевнені, дійсно хочете, справді, не можна скасувати, неможливо скасувати, назавжди, буде втрачено, остаточно',
  'ar du saker, vill du verkligen, kan inte angras, er du sikker, vil du virkelig, kan ikke fortrydes, kan ikke angres, ' +
    'permanent, gar forlorad, gar tabt, gar tapt',
  'haluatko varmasti, ei voi kumota, ei voi perua, pysyvasti, menetetaan',
  'opravdu chcete, nelze vratit, trvale, budou ztracen, naozaj chcete, naozaj, natrvalo, sa neda vratit, nemozno vratit',
  'biztosan, nem vonhato vissza, veglegesen, elvesz',
  'sigur doriti, sunteti sigur, nu poate fi anulat, definitiv, se vor pierde',
  'ειστε βεβαιοι, ειστε σιγουροι, δεν μπορει να αναιρεθει, οριστικ, μονιμα, θα χαθ',
  'apakah anda yakin, anda pasti, yakin ingin, tidak dapat dibatalkan, tidak bisa dibatalkan, tidak boleh dibuat asal, ' +
    'secara permanen, akan hilang, selamanya',
  'ban co chac, khong the hoan tac, vinh vien, se bi mat',
  'jeste li sigurni, zelite li zaista, ne moze se ponistiti, trajno, ste prepricani, ali res, ni mogoce razveljaviti, za vedno',
  '确定要, 確定要, 确定吗, 是否确定, 是否确认, 真的要, 无法撤销, 無法復原, 无法恢复, 無法還原, 无法还原, 不可撤销, 不可恢复, 永久, 将会丢失, 将丢失',
  '本当に, よろしいですか, 元に戻せません, 元に戻すことはできません, 取り消せません, 取り消すことはできません, 完全に, 失われます',
  '정말, 되돌릴 수 없, 취소할 수 없, 영구, 손실됩니다, 사라집니다',
  'هل أنت متأكد, هل تريد بالتأكيد, لا يمكن التراجع, نهائيا, بشكل دائم, سيتم فقد',
  'האם אתה בטוח, האם ברצונך, לא ניתן לבטל, לצמיתות, לתמיד',
  'क्या आप वाकई, क्या आप निश्चित, पूर्ववत नहीं, हमेशा के लिए, स्थायी रूप',
  'แน่ใจ, ไม่สามารถเลิกทำ, ไม่สามารถย้อน, อย่างถาวร, จะหายไป',
]
