# Brick'kitchen — Açık Kaynak Lansman ve Otorite Yol Haritası

**Geliştirici:** Mehmet Enes Turhan (`@kapos0`)  
**Repo:** `https://github.com/kapos0/kitchen-of-bricks`  
**Lisans:** GNU AGPLv3 (`AGPL-3.0-or-later`)

Bu yol haritası, önce **isim, prestij ve "ilk biz yaptık" öncülüğünü** küresel 3B baskı topluluğunda sabitlemek, ardından pasif destek (Buy Me a Coffee / GitHub Sponsors) ve istenirse ileride evden butik baskı hattına geçiş için adım adım hazırlanmıştır.

---

## Faz 1 — GitHub ve Destek Hesaplarını Hazırlama (1. Gün · ~30 Dakika)

### 1. Repoyu Sync Et ve GitHub Vitrinini Ayarla
AI Studio'dan repoyu `kapos0/kitchen-of-bricks` adresine pushladıktan sonra GitHub repo ayarlarında şu 4 kutuyu doldur:
- **About / Description:** `Turn any photo or prompt into a 3D-printable, hollow eco-filament brick figure with color-separated STL plates & animated assembly guide. 100% offline or Gemini AI.`
- **Website:** Canlı demo URL'in (AI Studio Shared App URL veya ileride kendi alan adın).
- **Topics (Etiketler):** `3d-printing`, `stl`, `bambu-lab`, `brick`, `voxel`, `threejs`, `typescript`, `react`, `electron`, `open-source`
- **Social Preview Image:** `Settings → General → Social preview` kısmına `docs/assets/studio-hero.png` görselini yükle (Reddit/Twitter/LinkedIn paylaşımlarında kart olarak görünür).

### 2. Buy Me a Coffee & GitHub Sponsors Bağlantılarını Aktifleştir
- **Buy Me a Coffee:** [buymeacoffee.com](https://buymeacoffee.com) üzerinden mümkünse **`kapos0`** kullanıcı adıyla hesap aç.
  - Eğer kullanıcı adın `kapos0` olursa **hiçbir kod değişikliği gerekmez**; hem `.github/FUNDING.yml` hem de uygulama içi **Destek Ol** penceresi anında çalışır.
  - Farklı bir kullanıcı adı seçersen sadece şu 2 yeri güncellemen yeterli:
    1. `src/config/creator.ts` içindeki `buyMeACoffeeHandle` ve `buyMeACoffeeUrl`
    2. `.github/FUNDING.yml` içindeki `buy_me_a_coffee` satırı
- **GitHub Sponsors:** [github.com/sponsors](https://github.com/sponsors) üzerinden `@kapos0` profilini aktifleştir (`.github/FUNDING.yml` hazır olduğu için repo tepesinde otomatik **Sponsor** butonu çıkar).

### 3. `v1.0.0` Resmi Sürümünü (GitHub Release) Yayınla
Zaman damgalı ilk sürüm otorite için çok önemlidir:
1. Yerel bilgisayarında masaüstü paketlerini al (isteğe bağlı ama çok yıldız getirir):
   ```bash
   pnpm pack:win     # release/Brick-kitchen-1.0.0-windows-portable-x64.exe
   pnpm pack:linux   # release/Brick-kitchen-1.0.0-linux-x64.AppImage
   ```
2. GitHub'da **Releases → Draft a new release** → Tag: **`v1.0.0`**, Title: **`Brick'kitchen v1.0.0 — First Public Release`**.
3. `.exe` ve `.AppImage` dosyalarını ekle ve yayınla.

---

## Faz 2 — Küresel Topluluk Lansmanı (1. Hafta)

Kısa bir **15–20 saniyelik ekran kaydı (MP4/GIF)** al: *Minecraft Tavuğu veya Doğum Günü Pastası → "Katman Ayır" animasyonu → Montaj Kılavuzu oynatma → Bambu P1S tablasında renk ayrımlı STL*. Video/GIF içeren paylaşımlar salt metin paylaşımlara göre 8–10 kat daha fazla etkileşim alır.

### 1. Gün: Reddit — `r/BambuLab` ve `r/3Dprinting` (En Yüksek Dönüşüm)
**Başlık (İngilizce):**
> I built a free open-source tool (Brick'kitchen) that turns any photo or prompt into a hollow, color-separated 3D-printable brick figure + step-by-step assembly booklet — works 100% offline, no AMS needed

**Kısa Açıklama Şablonu:**
> Hey makers! I built **Brick'kitchen** (AGPLv3) because I wanted to print custom brick figures on a regular single-extruder FDM printer without wasting half a spool on solid infill or filament purges.
>
> - **~45% less PLA:** automatically hollows interior bricks while keeping walls 6-connected.
> - **No AMS required:** sorts bricks into flat, support-free color plates (`0.10–0.25 mm` fit tolerance slider, `5–10 mm` pitch).
> - **3 export modes:** Modular 3D Bricks (ZIP + CSV BOM + printable PDF/HTML assembly booklet), Monolithic Shell STL (with optional breakaway supports), and 2D Side-Locked Mosaics.
> - **100% offline engine** (or optional Gemini AI with your own key).
>
> GitHub: https://github.com/kapos0/kitchen-of-bricks  
> Would love feedback on fit tolerances and slicer results if anyone tries a test print!

### 3. Gün: MakerWorld (Bambu Lab) & Printables (Gerçek Baskı Topluluğu)
- Brick'kitchen'dan 3 ücretsiz örnek modelin (ör. **Minecraft Chicken**, **Birthday Cake**, **Retro Camera**) STL + montaj kitapçığını paketleyip MakerWorld ve Printables'a yükle.
- Açıklamaya: *"Generated with Brick'kitchen (free & open-source by Mehmet Enes Turhan): https://github.com/kapos0/kitchen-of-bricks"* yaz. MakerWorld'deki indirmeler doğrudan puan (ve hatta ücretsiz filament/hediye çeki!) kazandırır.

### 4. Gün: Hacker News (`Show HN`)
**Başlık:**
> Show HN: Brick'kitchen – Open-source 3D-printable brick figure studio & STL engine (offline + AI)

İlk yorumda teknik detayları kısa ve samimi anlat: Oklab algısal renk eşleme, 6-komşuluk köprüleme + ekonomik kabuk boşaltma, kendi yazdığın watertight binary STL motoru ve 45 birim testi. HN geliştiricileri sıfırdan yazılmış saf geometri motorlarına bayılır.

### 6. Gün: Product Hunt & LinkedIn / X (Türkçe + İngilizce)
- **LinkedIn'de Türkçe hikaye:** Fikrin nasıl doğduğunu, 3B yazıcı ekonomisini neden çözdüğünü ve AGPLv3 ile dünyaya açtığını anlat + `docs/assets/studio-hero.png` ve `docs/assets/exploded-view.png` ekle. Kişisel markan ve teknik otoriten için çok güçlü bir vitrin olur.
- **Türk 3B Yazıcı Grupları (Telegram / Discord / Facebook / Technopat):** "Yerli ve tamamen ücretsiz açık kaynak 3B brick STL üreticisi yaptım" paylaşımı.

---

## Faz 3 — Talep Doğrulama ve İsteğe Bağlı Butik Baskı Geçişi (2–4. Hafta+)

Donanım almadan önce şu sinyalleri takip et:
1. GitHub yıldızları, Issue/Discussion yorumları ve Reddit/MakerWorld'deki gerçek baskı fotoğrafları ("ilk test baskımı aldım, `0.15 mm` tolerans Bambu'da tam oturdu" gibi).
2. Eğer topluluktan **"Yazıcım yok, kedimin / sevgilimin fotoğrafından kutulu set satın almak istiyorum"** talepleri birikmeye başlarsa:
   - 1–2 adet Bambu Lab A1 / A1 Mini ile küçük ölçekli test üretimine başla.
   - Uygulamanın ürettiği montaj kitapçığını renkli bastırıp tuğlaları renk renk kilitli poşetlere koyarak kraft kutuda paketle — eşinle birlikte evden yürütülebilecek yüksek kâr marjlı, kişiye özel butik hediye hattı hazır!
   - En büyük avantajın: *"Bu aracın yaratıcısının resmi atölyesi"* konumlandırmasıyla klonlardan ayrışırsın.

---

## Hızlı Kontrol Listesi
- [ ] Repo GitHub'a sync edildi (`kapos0/kitchen-of-bricks`)
- [ ] GitHub About, Website, Topics ve Social Preview (`docs/assets/studio-hero.png`) eklendi
- [ ] Buy Me a Coffee (`kapos0`) ve GitHub Sponsors aktifleştirildi
- [ ] `v1.0.0` Release oluşturuldu (isteğe bağlı `.exe` / `.AppImage` eklendi)
- [ ] 15 saniyelik demo videosu kaydedildi
- [ ] `r/BambuLab`, `r/3Dprinting`, `Show HN` ve LinkedIn paylaşımları yapıldı
