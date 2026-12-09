# Desk Spider Pet

Windows 11 uchun ultrayengil, to‘liq oflayn va real-time 3D PBR grafikali desktop o‘rgimchak hamroh ilovasi (**Tauri v2 + Rust Win32 + Three.js WebGL2**).

## Asosiy imkoniyatlar
- **3 ta realistik 3D tur:** *Jumping Spider* (*Habronattus coecatus*), *Wolf Spider* (*Rabidosa rabida*), *Black Widow* (*Latrodectus mactans*). Har birining xatti-harakati biologiyasiga mos: faqat qora beva to‘r to‘qiydi (burchakda, devorlarga tortilgan nurlar va halqalar) va ko‘p vaqtini to‘r markazida o‘lja poylab o‘tkazadi, sakrovchi o‘rgimchak kunduzi, bo‘ri o‘rgimchak va qora beva kechasi faolroq ovlaydi. Terrarium'da manbalari bilan ilmiy ma’lumotnoma bor — protsedural PBR xitin teksturalari, 8 ta yaltiroq ko‘z (`ocelli`), mayin tukchalar (`InstancedMesh` setae), harakatlanuvchi pedipalplar va real-time stol soyasi (`ShadowMaterial`).
- **8-oyoqli 3D IK va Alternating Tetrapod Gait:** Har bir oyoq bo‘g‘imi (`coxa`, `femur`, `tibia`, `tarsus`) analitik IK bilan hisoblanadi; oyoqlar sirtdan sirpanmaydi.
- **Win32 Oynalar Fizikasi:** Ochiq oynalar chekkasida yurish (`DWMWA_EXTENDED_FRAME_BOUNDS`), oyna orqasiga yashirinib mo‘ralash (`Invisible Occluder`), oyna yopilganda ipak arqonda tushish (`RAPPEL`), va to‘liq ekranli o‘yin/videoda avtomatik yashirinish (`SHQueryUserNotificationState`).
- **Elastik Verlet To‘rlar va Ekosistema:** Oyna va ekran burchaklariga bog‘lanuvchi tebranuvchi to‘rlar, 4 xil hasharot (*Fruit Fly*, *Mosquito*, *Moth*, *Firefly*), ovlash, XP orqali o‘sish va shaffof po‘st tashlash (`Exuvia`).
- **Mikro-ASMR Audio va Interaktiv Rejimlar:** Web Audio API orqali sintezlangan qadam/to‘r/ov tovushlari, **Lazer O‘yinchoq** va **Qo‘lda Oziqlantirish** rejimlari.
- **Oflayn va Maxfiy:** Akkaunt yo‘q, internet faqat ixtiyoriy AI suhbat yoqilganda ishlatiladi (pastga qarang); klaviatura matni yozib olinmaydi (`GetLastInputInfo` faqat vaqt impulsini oladi), ixtiyoriy ekran yorqinligi detektori esa faqat RAM’da hisoblanadi.

## Hayot va o‘yin
- **Chegara:** Terrarium'dagi „Chegara belgilash“ (yoki tray menyusi) bilan sichqonchada to‘rtburchak chizasiz; o‘rgimchaklar, hasharotlar, to‘r va uyalar shu hudud ichida qoladi. Tashqarida qolgan o‘rgimchak hududga o‘zi yurib kiradi.
- **Tuxum:** voyaga yetgan ona (mehri 70%+) tuxum joyini o‘zi tanlaydi (qora beva to‘riga osadi, boshqalar uyasiga yoki pana burchakka qo‘yadi). Tuxum 25% dan boshlanadi, har kuni +28%; kuniga 2 marta isitsangiz (Erkalash rejimida tuxumga bosib) yana +28% dan. 100% bo‘lganda bosib yorasiz.
- **Zerikish:** 4 daqiqa hech narsa bo‘lmasa, o‘rgimchak „Zerikdim!“ deydi va o‘z ipida osilib o‘ynaydi.
- **Ov:** tinch turgan hasharotni o‘rgimchak engashib, qadam-qadam poylab, keyin sakrab tutadi.
- **O‘rgimchaklar** bir-birining ustidan o‘tmaydi, siz yozayotgan joydan (matn kursori atrofidan) uzoq yuradi.

## Resurslar
Ilovaning o‘z kodi ~20 MB; umumiy xotiraning asosiy qismi (~450–500 MB) WebView2'ning butun ekranli 3D qatlami. Terrarium oynasi yopilganda xotiradan butunlay chiqariladi. Tinch paytda kadrlar soni 30 ga, hamma uxlaganda 10 ga tushadi; tinch to‘rlar hisoblanmaydi.

## Tillar
Ilova o‘zbek (standart), ingliz va rus tillarida ishlaydi. Tilni Terrarium'dagi „Til“ bo‘limidan almashtirasiz; tray menyusi ham shu tilga o‘tadi. Yangi matn qo‘shilganda uni `src/shared/locales/` dagi uchala lug‘atga yozish shart (testlar tekshiradi).

## AI suhbat (ixtiyoriy)
Terrarium'dagi „AI suhbat“ kartasida o‘rgimchak bilan o‘zbek, ingliz yoki rus tilida gaplashish mumkin. Buning uchun o‘zingizning API kalitingiz kerak: **Google Gemini** (bepul tarifi bor), **OpenAI** yoki **Anthropic (Claude)**.
- Kalit Windows DPAPI bilan shifrlanib `%APPDATA%\DeskSpiderPet\ai\` papkasiga yoziladi va hech qachon WebView'ga qaytarilmaydi.
- Provayderga faqat siz yozgan xabarlar va o‘rgimchakning qisqa „xarakter“ ko‘rsatmasi (ismi, turi, darajasi, til) yuboriladi. Ekran, oynalar va klaviatura yuborilmaydi, suhbat diskka yozilmaydi.
- Standart modellar: `gemini-3.8-flash`, `gpt-6.2-astra`, `claude-opus-5`; „Qo‘shimcha sozlama“da boshqa model nomini yozish mumkin.
- Claude uchun server tomonidagi refusal fallback yoqilgan (`fallbacks: "default"`): asosiy model javob berishdan bosh tortsa, so‘rov mos zaxira modelga yo‘naltiriladi.
- Javobning qisqa nusxasi o‘rgimchak ustida pufakcha bo‘lib ham chiqadi.

## Qisqa tugmalar
- `Ctrl+Alt+O` — Terrarium boshqaruv panelini ochish
- `Ctrl+Alt+S` — O‘rgimchaklarni ko‘rsatish / yashirish
- `Ctrl+Alt+L` — Lazer o‘yinchoq rejimini yoqish / o‘chirish
- `Ctrl+Alt+F` — Tasodifiy hasharot tashlash
- `Ctrl+Alt+P` — Erkalash rejimini yoqish / o‘chirish
- `Ctrl+Alt+C` — O‘rgimchaklarni chaqirish (ishonchi „Qiziqib qoldi“ va undan yuqori bo‘lganlari keladi)

## Ishonch yo‘li
Har bir o‘rgimchak **Hali qo‘rqadi** bosqichidan boshlanadi va sizga asta-sekin o‘rganadi:
**Hali qo‘rqadi → Ehtiyotkor → Qiziqib qoldi → Do‘st → Eng yaqin do‘st**.
- Cursor bilan quvlasangiz qochadi va ishonchi biroz pasayadi; sekin yaqinlashib silasangiz, ishonch oshadi.
- **Qiziqib qoldi** (40+) bosqichdan boshlab chaqirganingizda keladi.
- **Eng yaqin do‘st** (80+) o‘rgimchak to‘xtab turgan cursor ustiga chiqib, u bilan birga yuradi. Cursorni keskin silkitsangiz tushib ketadi.
- `Esc` (yoki o‘ng tugma) — Interaktiv rejimdan chiqish

## Ishlab chiqish va tekshirish
```powershell
npm install
npm run typecheck
npm run test
cargo test --manifest-path src-tauri/Cargo.toml
npm run tauri build
```
