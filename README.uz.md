<div align="center">

# Desk Spider Pet (O‘zbekcha qo‘llanma)

**Windows 10 / 11 uchun 3D ish stoli o‘rgimchak hamroh va interaktiv virtual pet**  
**Tauri v2**, **Rust (Win32 API)** va **Three.js (WebGL2)** asosida yozilgan — oflayn, yengil va maxfiy.

> **Til / Language:** [English (README.md)](./README.md) | **O‘zbekcha**

[![Windows 10/11](https://img.shields.io/badge/Windows-10%20%2F%2011-0078D6?logo=windows&logoColor=white)](https://github.com/Kingprogrammer07/desk-spider/releases)
[![Tauri v2](https://img.shields.io/badge/Tauri-v2-24C8DB?logo=tauri&logoColor=white)](https://v2.tauri.app/)
[![Three.js WebGL2](https://img.shields.io/badge/Three.js-WebGL2-000000?logo=threedotjs&logoColor=white)](https://threejs.org/)
[![License: MIT](https://img.shields.io/badge/License-MIT-green.svg)](./LICENSE)
[![Creator Telegram](https://img.shields.io/badge/Creator-%40java__strong-26A5E4?logo=telegram&logoColor=white)](https://t.me/java_strong)

<br/>

![Desk Spider Pet — 3D Desktop Overlay va Chegara Rejimi Demosi](./docs/demo.gif)

</div>

---

## Qanday o‘rnatish kerak (Windows)

### 1-usul: Tayyor `.exe` o‘rnatuvchi (Oddiy foydalanuvchilar uchun)

1. [GitHub Releases](https://github.com/Kingprogrammer07/desk-spider/releases) sahifasidan eng oxirgi `Desk Spider Pet_<versiya>_x64-setup.exe` faylini yuklab oling.
2. O‘rnatuvchini ishga tushiring. *(Open-source versiya imzolanmagani uchun Windows SmartScreen oynasi chiqsa: **More info -> Run anyway** bosing.)*
3. Ilova tizim patnisida (**Tray**, soat yonida) ishlaydi. Boshqaruv oynasini ochish uchun **`Ctrl+Alt+O`** bosing yoki tray ikonkasini bosing.

### Ma’lumotlarni yo‘qotmasdan yangilash (Upgrade)

Yangi versiya o‘rnatuvchisini ustidan ishga tushirish (yoki `git pull` + qayta build qilish) barcha yutuqlaringizni `%APPDATA%\DeskSpiderPet\` papkasida avtomatik saqlab qoladi:

| Fayl / papka | Saqlanadigan ma’lumotlar |
| --- | --- |
| `config.json` | O‘rgimchaklar, daraja (level), XP, ishonch, xarakter, kundalik, oila daraxti, tuxumlar va `PlayZone` chegarasi |
| `assistant.json` | Pomodoro ish/dam olish vaqtlari va eslatmalar |
| `album/` | Terrarium 3D studiyasida olingan PNG suratlar (500 tagacha) |
| `ai/` | Windows DPAPI bilan shifrlangan AI kalitlar va ixtiyoriy suhbat tarixi |

Yangilashdan oldin tray menyudan **Chiqish** orqali eski jarayonni yopib qo‘ysangiz bas.

---

## Qanday ishlatish kerak (Bosqichma-bosqich)

### 1. Terrarium boshqaruv panelini ochish
**`Ctrl+Alt+O`** ni bosing. Bu yerda **Tungi** (standart) yoki **Yorug‘ (*Ipak tong*)** mavzuni tanlash, tilni (**O‘zbekcha / English / Русский**) almashtirish va **5 tagacha o‘rgimchak** boqish mumkin.

![Desk Spider Pet — Terrarium Paneli](./docs/terrarium.png)

### 2. Oziqlantirish, Erkalash va O‘ynatish
- **Erkalash (`Ctrl+Alt+P`):** O‘rgimchakni sichqoncha bilan ohista silab ishonch va mehr orttiring (yoki tuxum xaltasini isiting). Oddiy rejimga qaytish uchun **`Esc`** yoki o‘ng tugmani bosing.
- **Hasharot tashlash (`Ctrl+Alt+F`):** Meva pashshasi, chivin, kapalak yoki yaltiroq qo‘ng‘iz tashlang (yoki **Qo‘lda oziqlantirish** bilan kerakli joyga qo‘ying).
- **Lazer o‘yinchoq (`Ctrl+Alt+L`):** O‘rgimchaklarni ekranda lazer nuri ortidan yugurtiring va sakrating.
- **Chaqirish (`Ctrl+Alt+C`):** Ishonchi **40+** (`Qiziqib qoldi`) ga yetgan o‘rgimchaklar chaqirganingizda yoningizga keladi; **80+** (`Eng yaqin do‘st`) da esa kursoringiz ustiga chiqib o‘tiradi.

### 3. O‘rgimchaklar chiqmaydigan chegara belgilash (`PlayZone`)
1. Terrarium yoki tray menyudan **Chegara belgilash** tugmasini bosing.
2. Ekranda sichqoncha bilan kerakli to‘rtburchak hududni torting (`140 × 120 px` dan katta).
3. Endi barcha o‘rgimchaklar, hasharotlar, to‘rlar va uyalar faqat shu chegara ichida qoladi. **Chegarani olish** bilan istalgan payt butun ekranga qaytasiz.

### 4. To‘rlar, Uya-joy va Tabiiy Xulq
- **Qora beva (*Latrodectus mactans*):** Ochiq ekran burchaklari, oynalar oralig‘i yoki `PlayZone` burchaklarida elastik `Verlet` ipak to‘ri (`beginSheetWeb`) to‘qiydi va hasharotlarni ipak bilan o‘raydi.
- **Sakrovchi o‘rgimchak (*Habronattus coecatus*):** Kunduzgi chaqqon ovchi; poylab sakraydi va burchaklarda ipak chodir quradi.
- **Bo‘ri o‘rgimchak (*Rabidosa rabida*):** Tungi yuguruvchi; pastki burchakda soyali in quradi.
- **To‘qlik va Resurs tejash:** 1–2 hasharot yegach o‘rgimchak to‘yadi; hamma to‘q paytda ortiqcha hasharot tug‘ilishi to‘xtaydi (`liveCap = 0`), kadrlar soni esa tinch paytda `30` / `10` FPS gacha tushadi.

### 5. Tuxum qo‘yish, Nasl va Ixtiyoriy AI Suhbat
- Voyaga yetgan (**6+ daraja**, **70%+ mehr**) o‘rgimchak bilan **Tuxum qo‘yish** tugmasini bosing. Har kuni `+28%` va kuniga 2 marta silab isitish bilan `100%` da yangi nasl chiqadi (onasi ortidan ergashadi!).
- **AI Suhbat:** **Google Gemini** (`gemini-3.8-flash`), **OpenAI** (`gpt-6.2-astra`), **Anthropic** (`claude-opus-5`) yoki oflayn **Lokal Ollama** (`llama3.2` — `127.0.0.1:11434`, API kalitsiz) orqali suhbatlashing. Kalitlar Windows DPAPI da shifrlanadi; ekran va tugmalar matni kuzatilmaydi.

---

## Qisqa tugmalar

| Tugma | Vazifasi |
| --- | --- |
| `Ctrl+Alt+O` | Terrarium boshqaruv panelini ochish |
| `Ctrl+Alt+S` | Overlayni ko‘rsatish / yashirish |
| `Ctrl+Alt+L` | Lazer o‘yinchoq rejimini yoqish / o‘chirish |
| `Ctrl+Alt+P` | Erkalash rejimi |
| `Ctrl+Alt+F` | Tasodifiy hasharot tashlash |
| `Ctrl+Alt+C` | Ishonchi `40+` o‘rgimchaklarni chaqirish |
| `Esc` / O‘ng tugma | Interaktiv rejimdan darhol chiqish |

---

## Manba koddan yig‘ish (Dasturchilar uchun)

Kerakli vositalar (Windows 10/11): **Node.js 22+**, **Rust (`rustup` / `cargo`)**, **Visual Studio C++ Build Tools (MSVC)**.

```powershell
npm ci
npm run typecheck
npx vitest run
cargo test --manifest-path src-tauri/Cargo.toml

# Ishlab chiqish rejimi
npm run tauri dev

# Release installer (.exe) yig‘ish (avval ishlayotgan ilovani yoping)
Get-Process -Name "desk-spider-pet" -ErrorAction SilentlyContinue | Stop-Process -Force
npx tauri build
```

Hissa qo‘shish qoidalari uchun [CONTRIBUTING.md](./CONTRIBUTING.md) va [AGENTS.md](./AGENTS.md) ni o‘qing.

---

## Muallif va Litsenziya

- **Muallif:** Created by [https://t.me/java_strong](https://t.me/java_strong)
- **Kod litsenziyasi:** [MIT License](./LICENSE)
- **3D modellar:** `public/models/*.glb` fayllari [CREDITS.md](./CREDITS.md) va [docs/RELEASE.md](./docs/RELEASE.md) bo‘yicha o‘z litsenziyalariga ega (`jumping.glb` — `CC BY-NC`).
