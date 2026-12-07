# Desk Spider Pet

Windows 11 uchun ultrayengil, to‘liq oflayn va real-time 3D PBR grafikali desktop o‘rgimchak hamroh ilovasi (**Tauri v2 + Rust Win32 + Three.js WebGL2**).

## Asosiy imkoniyatlar
- **3 ta realistik 3D tur:** *Jumping Spider* (*Habronattus coecatus*), *Wolf Spider* (*Rabidosa rabida*), *Black Widow* (*Latrodectus mactans*). Har birining xatti-harakati biologiyasiga mos: faqat qora beva chigal to‘r (cobweb) to‘qiydi, sakrovchi o‘rgimchak kunduzi, bo‘ri o‘rgimchak va qora beva kechasi faolroq ovlaydi. Terrarium'da manbalari bilan ilmiy ma’lumotnoma bor — protsedural PBR xitin teksturalari, 8 ta yaltiroq ko‘z (`ocelli`), mayin tukchalar (`InstancedMesh` setae), harakatlanuvchi pedipalplar va real-time stol soyasi (`ShadowMaterial`).
- **8-oyoqli 3D IK va Alternating Tetrapod Gait:** Har bir oyoq bo‘g‘imi (`coxa`, `femur`, `tibia`, `tarsus`) analitik IK bilan hisoblanadi; oyoqlar sirtdan sirpanmaydi.
- **Win32 Oynalar Fizikasi:** Ochiq oynalar chekkasida yurish (`DWMWA_EXTENDED_FRAME_BOUNDS`), oyna orqasiga yashirinib mo‘ralash (`Invisible Occluder`), oyna yopilganda ipak arqonda tushish (`RAPPEL`), va to‘liq ekranli o‘yin/videoda avtomatik yashirinish (`SHQueryUserNotificationState`).
- **Elastik Verlet To‘rlar va Ekosistema:** Oyna va ekran burchaklariga bog‘lanuvchi tebranuvchi to‘rlar, 4 xil hasharot (*Fruit Fly*, *Mosquito*, *Moth*, *Firefly*), ovlash, XP orqali o‘sish va shaffof po‘st tashlash (`Exuvia`).
- **Mikro-ASMR Audio va Interaktiv Rejimlar:** Web Audio API orqali sintezlangan qadam/to‘r/ov tovushlari, **Lazer O‘yinchoq** va **Qo‘lda Oziqlantirish** rejimlari.
- **100% Oflayn va Maxfiy:** Internet va akkaunt yo‘q; klaviatura matni yozib olinmaydi (`GetLastInputInfo` faqat vaqt impulsini oladi), ixtiyoriy ekran yorqinligi detektori esa faqat RAM’da hisoblanadi.

## Tillar
Ilova o‘zbek (standart), ingliz va rus tillarida ishlaydi. Tilni Terrarium'dagi „Til“ bo‘limidan almashtirasiz; tray menyusi ham shu tilga o‘tadi. Yangi matn qo‘shilganda uni `src/shared/locales/` dagi uchala lug‘atga yozish shart (testlar tekshiradi).

## Qisqa tugmalar
- `Ctrl+Alt+O` — Terrarium boshqaruv panelini ochish
- `Ctrl+Alt+S` — O‘rgimchaklarni ko‘rsatish / yashirish
- `Ctrl+Alt+L` — Lazer o‘yinchoq rejimini yoqish / o‘chirish
- `Ctrl+Alt+F` — Tasodifiy hasharot tashlash
- `Ctrl+Alt+P` — Erkalash rejimini yoqish / o‘chirish
- `Ctrl+Alt+C` — O‘rgimchaklarni chaqirish (ishonchi „Qiziquvchan“ va undan yuqori bo‘lganlari keladi)

## Ishonch yo‘li
Har bir o‘rgimchak **Yovvoyi** bo‘lib boshlanadi va sizga asta-sekin o‘rganadi:
**Yovvoyi → Hushyor → Qiziquvchan → Do‘st → Sodiq**.
- Cursor bilan quvlasangiz qochadi va ishonchi biroz pasayadi; sekin yaqinlashib silasangiz, ishonch oshadi.
- **Qiziquvchan** (40+) bosqichdan boshlab chaqirganingizda keladi.
- **Sodiq** (80+) o‘rgimchak to‘xtab turgan cursor ustiga chiqib, u bilan birga yuradi. Cursorni keskin silkitsangiz tushib ketadi.
- `Esc` (yoki o‘ng tugma) — Interaktiv rejimdan chiqish

## Ishlab chiqish va tekshirish
```powershell
npm install
npm run typecheck
npm run test
cargo test --manifest-path src-tauri/Cargo.toml
npm run tauri build
```
