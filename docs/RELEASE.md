# Microsoft Store relizi: tayyorgarlik ro‘yxati

Holat (2026-12-07): ilova hozircha **bepul** chiqadi (raqib ilovasi sotib olinmaydi).
Bepul, reklamasiz tarqatishda CC BY-NC model ham ishlatilishi mumkin; pullik versiyaga
o‘tishdan oldin 1-bo‘limdagi litsenziyalar hal qilinishi shart. Kod imzolash har holda kerak.

## 1. Litsenziyalar (bloklovchi)

| Model | Litsenziya | Pullik relizda | Kerakli harakat |
| --- | --- | --- | --- |
| `jumping.glb` (Living Library 3D) | CC BY-NC | **Mumkin emas** | Modelni almashtirish, muallifdan tijoriy ruxsat olish yoki ilovani bepul tarqatish |
| `wolf.glb`, `insect_fruit_fly.glb`, `insect_firefly.glb` | CC BY 4.0 | Mumkin | Ilova ichida muallifni ko‘rsatish |
| `insect_moth.glb` | CC BY-SA 4.0 | Mumkin | Muallifni ko‘rsatish; o‘zgartirilgan model ham CC BY-SA ostida tarqatiladi |
| `black_widow.glb` (BlendSwap) | CC0 | Mumkin | Talab yo‘q (`BLENDSWAP_LICENSE.txt` saqlanadi) |
| `insect_mosquito.glb` | **Noma’lum** | **Aniqlanmagan** | `CREDITS.md` da manbasi yo‘q: muallif va litsenziyani topish yoki modelni almashtirish |

CC BY/BY-SA talabi bajarilgan: mualliflar ro‘yxati Terrarium'dagi „3D Model Mualliflari“
kartasida ko‘rinadi (`src/control/credits.ts`). Model almashtirilsa, uni `CREDITS.md` bilan birga yangilash kerak.

## 2. Hisob va paket

1. Partner Center'da developer hisobi ochish. Jismoniy shaxslar uchun ro‘yxatdan o‘tish 2025-yil
   sentyabridan beri bepul ([e'lon](https://blogs.windows.com/windowsdeveloper/2025/09/10/free-developer-registration-for-individual-developers-on-microsoft-store/),
   [boshlash](https://learn.microsoft.com/en-us/windows/apps/publish/get-started)).
2. Paket turini tanlash:
   - **EXE/MSI** (hozirgi `npx tauri build` NSIS o‘rnatuvchisi). Store uni qayta imzolamaydi:
     Authenticode sertifikati bilan o‘zingiz imzolaysiz. O‘rnatuvchi oflayn bo‘lishi, jim
     (silent) o‘rnatishni qo‘llab-quvvatlashi va o‘z serveringizda o‘zgarmas URL bilan turishi
     kerak ([talablar](https://learn.microsoft.com/en-us/windows/apps/publish/publish-your-app/msi/create-app-submission)).
   - **MSIX** (Microsoft tavsiya qiladi). Bunda Store paketni o‘zi imzolaydi
     ([MSIX talablari](https://learn.microsoft.com/en-us/windows/apps/publish/publish-your-app/msix/app-package-requirements)).
3. `src-tauri/tauri.conf.json`: `version`, `publisher`, `identifier` (`uz.deskspider.pet`) va
   ikonkalarni yakuniy ko‘rinishga keltirish.

## 3. Reliz oldidan tekshiruv (`AGENTS.md` §7)

```powershell
npm run typecheck
npx vitest run
cargo test --manifest-path src-tauri/Cargo.toml
npx tauri build
```

Keyin toza Windows foydalanuvchisida o‘rnatib, quyidagilarni ko‘z bilan tekshirish kerak:
click-through ishlaydi, `Esc` interaktiv rejimdan chiqaradi, to‘liq ekranda yashirinadi,
eski `config.json` darajalari saqlanib qoladi.

## 4. Store sahifasi

- Tavsif (o‘zbek va ingliz): mehr, ishonch yo‘li, xarakter va kundalik, to‘liq oflayn ishlash.
- Maxfiylik siyosati: tugma bosishlar, oyna nomlari va skrinshotlar yig‘ilmaydi. Albom faqat
  Terrarium'dagi 3D o‘rgimchak suratini saqlaydi.
- Skrinshotlar: ish stolidagi o‘rgimchak, level kartochkasi, Terrarium (xarakter, kundalik, oila daraxti).
