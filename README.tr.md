<div align="center">

# Brick'kitchen — 3B Brick Tasarım ve 3B Yazıcı STL Atölyesi

**Fotoğraftan veya metin tarifinden 3B yazıcıda basılabilir, ekonomik filamentli modüler 3B brick figürler, renk ayrımlı STL tablaları, animasyonlu montaj kılavuzu ve yazdırılabilir PDF kitapçık üreten açık kaynak atölye.**

*API anahtarı olmadan %100 çevrimdışı yerel 3B ve fotoğraf motoruyla çalışır — isteğe bağlı olarak Gemini AI ile güçlendirilebilir.*

[![Canlı Demo](https://img.shields.io/badge/Canl%C4%B1%20Demo-kitchenofbricks.netlify.app-D9381E.svg)](https://kitchenofbricks.netlify.app/)
[![Lisans: AGPL v3](https://img.shields.io/badge/Lisans-AGPL%20v3-1E2022.svg)](./LICENSE)
[![Çevrimdışı Hazır](https://img.shields.io/badge/Yerel%203B%20Motor-API%20Anahtars%C4%B1z%20%C3%87al%C4%B1%C5%9F%C4%B1r-2E7D32.svg)](#hızlı-başlangıç)
[![Buy Me a Coffee](https://img.shields.io/badge/Buy%20Me%20a%20Coffee-Kahve%20Ismarla-FFDD00.svg?logo=buy-me-a-coffee&logoColor=1E2022)](https://buymeacoffee.com/kapos0)
[![GitHub Sponsors](https://img.shields.io/badge/Sponsor-@kapos0-EA4AAA.svg?logo=github-sponsors&logoColor=white)](https://github.com/sponsors/kapos0)

**[Canlı Web Uygulamasını Dene](https://kitchenofbricks.netlify.app/)** · **[Masaüstü İndir (Releases)](https://github.com/kapos0/kitchen-of-bricks/releases)** · **[English README](./README.md)** · **[Katkı Rehberi](./CONTRIBUTING.md)**

<br />

![Brick'kitchen 3B Stüdyo](./docs/assets/studio-hero.png)

</div>

---

## Neden Brick'kitchen?

Çoğu voksel veya blok aracı yalnızca ekranda güzel görünür. **Brick'kitchen**, Bambu Lab, Prusa, Ender ve tüm FDM 3B yazıcılarda **gerçekten basılıp birleştirilebilecek** fiziksel setler üretmek için tasarlandı:

- **%45'e Varan Filament Tasarrufu (Ekonomik Kabuk):** Modelin içindeki görünmeyen dolguyu otomatik olarak boşaltır, dış kabuğu ve yer bağlantısını koruyarak PLA harcamasını ve baskı süresini ciddi ölçüde düşürür.
- **Çok Renkli Yazıcı (AMS) Gerekmez:** Mod A, tüm tuğlaları filament rengine göre ayrı baskı tablalarına dizer (`0.10–0.25 mm` geçme toleransı, `5–10 mm` çivi ölçeği). Her rengi ayrı basıp gerçek bir brick seti gibi birleştirebilirsiniz.
- **Tek Atölyede 3 Baskı Modu:**
  - **Mod A — Parçalı 3B Brick:** Renk bazlı baskı tablaları + tek tıkla ZIP paketi (STL + CSV parça listesi + yazdırılabilir HTML/PDF montaj kitapçığı).
  - **Mod B — Tek Parça (Monolitik) STL:** Üst çivili tek parça kabuk, sarkma (overhang) analizi ve isteğe bağlı kırılabilir konik destek direkleri.
  - **Mod C — 2B Mozaik:** Tek katmanlı renk ayrımlı ve `<= 45°` desteksiz dikey kırlangıç kilitli duvar/masa mozaikleri.
- **%100 Çevrimdışı Motor + İsteğe Bağlı Kendi Anahtarını Getir (BYOK) Gemini AI:**
  - **Yerel 3B & 2B Motor:** Oklab algısal renk eşlemeli fotoğraftan 3B heykel dönüştürücü, 14 hazır şablon ve 30+ yerel 3B arketip (şövalye, denizaltı, deniz feneri, kamyon, köpekbalığı, balina, uçak, gemi, doğum günü pastası, hamburger, retro kamera, gitar, kelebek, kurbağa, şampiyonluk kupası, taç vb.).
  - **Kullanıcı API Anahtarı & Netlify Desteği:** Web ve Electron arayüzünden kullanıcılar **kendi Gemini API anahtarlarını** girebilir (maliyet doğrudan kendi Google hesabına yansır). `netlify/functions/*` ve `src/server/brickAiHandler.ts` sayesinde Netlify'da sıfır sunucu maliyetiyle (`REQUIRE_USER_API_KEY=true`) çalışır.
- **Animasyonlu Montaj Kılavuzu & Canlı Katman Editörü:** Yay fizikli adım adım tuğla yerleşimi (`0.5× / 1× / 2×`), Katman Ayır (Exploded View), 360° döner sahne, baştan inşa akışı, 40 renkli PLA paletli X-simetrili katman editörü ve `.brickkitchen.json` proje kaydetme/açma.
- **Çift Dilli Arayüz (TR | EN):** Üst çubuktan anında Türkçe/İngilizce geçiş, tarayıcı diline göre otomatik seçim (`?lang=tr` / `?lang=en`), yerelleştirilmiş 40 PLA renk adı, ₺/$ filament maliyet hesabı ve seçilen dilde HTML/PDF montaj kitapçığı ile CSV parça listesi.

---

## Ekran Görüntüleri

| Katman Ayır (Exploded View) | Adım Adım Montaj Kılavuzu |
| :---: | :---: |
| ![Katman Ayır](./docs/assets/exploded-view.png) | ![Montaj Kılavuzu](./docs/assets/assembly-guide.png) |

| Canlı 3B Vurgulu Katman Editörü | 3B Yazıcı Tablası ve STL Atölyesi |
| :---: | :---: |
| ![Katman Editörü](./docs/assets/layer-editor.png) | ![Baskı ve STL](./docs/assets/print-workbench.png) |

---

## Hızlı Başlangıç

### Gereksinimler
- Node.js `22.18+` (veya `--experimental-strip-types` ile `22.14–22.17`)
- `pnpm` `10+`

```bash
git clone https://github.com/kapos0/kitchen-of-bricks.git
cd kitchen-of-bricks
pnpm install
pnpm dev
```

Tarayıcıda **`http://localhost:3000`** adresini açın.

### İsteğe Bağlı AI Anahtarı (BYOK — Web, Netlify & Electron)
Tüm yerel 3B/2B motorlar, katman editörü, montaj kılavuzu ve STL araçları API anahtarı olmadan çevrimdışı çalışır. İsteğe bağlı Gemini AI için:
- Üst çubuktaki **AI / API Anahtarı** düğmesinden kendi anahtarınızı doğrudan arayüze girebilirsiniz (sunucuda saklanmaz veya günlüklenmez).
- Netlify dağıtımlarında `netlify/functions/*` otomatik olarak `/api/health`, `/api/verify-ai-key` ve `/api/generate-brick-model` uç noktalarını sunar; sunucu sahibi maliyeti tamamen kapatmak için `REQUIRE_USER_API_KEY=true` ayarlayabilir.
- Kendi sunucunuzda barındırırken:

```bash
cp .env.example .env
# İsteğe bağlı sunucu anahtarı (boş bırakırsanız BYOK / çevrimdışı çalışır):
# GEMINI_API_KEY=...
# REQUIRE_USER_API_KEY=true
```

### Masaüstü Uygulaması (Electron — Windows & Linux)

```bash
pnpm electron:start   # Masaüstü penceresini başlatır
pnpm pack:win         # release/Brick-kitchen-1.0.0-windows-portable-x64.exe
pnpm pack:linux       # Linux AppImage + FUSE gerektirmeyen .tar.gz
pnpm check            # Tip kontrolü + 53 birim testi + web ve Electron derlemesi
```

---

## Geliştirici & Destek

Brick'kitchen, **Mehmet Enes Turhan** ([@kapos0](https://github.com/kapos0)) tarafından geliştirilmiş ücretsiz ve açık kaynak bir projedir.

- ⭐ Projeyi faydalı bulduysanız GitHub'da **yıldız (Star)** vererek daha fazla 3B yazıcı kullanıcısına ulaşmasına destek olabilirsiniz.
- ☕ Yeni modeller ve filament testleri için **[Buy Me a Coffee](https://buymeacoffee.com/kapos0)** veya **[GitHub Sponsors](https://github.com/sponsors/kapos0)** üzerinden destek olabilirsiniz.

---

## Lisans

Telif Hakkı © 2026 **Mehmet Enes Turhan** ([@kapos0](https://github.com/kapos0)).

Bu proje **GNU Affero General Public License v3.0 (AGPL-3.0-or-later)** ile lisanslanmıştır. Ayrıntılar için [LICENSE](./LICENSE) dosyasına bakın.
