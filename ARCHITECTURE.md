# Brick'kitchen (`kitchen-of-bricks`) — Teknik Mimari ve Algoritma Dokümantasyonu

Bu doküman, projeyi dışarıdan okuyan bir geliştiricinin uygulamanın iş akışını, 2B→3B dönüşüm algoritmalarını, renk eşleştirme matematiğini, parça birleştirme (greedy meshing) stratejisini, 3D yazıcı baskı/STL üretim hattını ve arayüz mimarisini baştan sona anlayabilmesi için hazırlanmıştır.

---

## 1. Projenin Amacı ve Genel Bakış

**Brick'kitchen**, kullanıcıların yüklediği 2B görselleri (PNG, JPG, WEBP) veya uygulama içi prosedürel örnek modelleri analiz ederek:
1. **Gerçekçi fiziksel ölçülere sahip 3B tuğla (brick) modellerine** dönüştüren,
2. Katman katman **etkileşimli 3B kurulum kılavuzu** ve **yapısal bütünlük analizi** sunan,
3. Üretilen modeli renklere göre **3D yazıcı tablalarına otomatik yerleştiren (packing)** ve yazdırılabilir **Binary STL** dosyaları olarak dışa aktaran,
4. Hem web tarayıcısında (Next.js) hem de masaüstü uygulaması (Electron) olarak çalışabilen tam kapsamlı bir stüdyo uygulamasıdır.

### Teknoloji Yığını
| Katman | Teknoloji |
| :--- | :--- |
| **Çatı (Framework)** | Next.js 16.4.3 (App Router, Turbopack, React Compiler), React 19, TypeScript 5 |
| **Stil** | Tailwind CSS v4 |
| **Durum Yönetimi** | Zustand 5 (`src/store/useBrickStore.ts`) |
| **3B Görselleştirme** | Three.js 0.182, `@react-three/fiber` v9, `@react-three/drei` v10 |
| **3D Baskı / Geometri** | `three-stdlib` (`STLExporter`), `BufferGeometryUtils.mergeGeometries` |
| **Masaüstü Paketi** | Electron 35 (`electron/main.js`), `electron-serve`, `electron-builder` |
| **Test Koşucu** | Node.js yerleşik test runner (`node:test`) + `tsx` |

---

## 2. Dizin ve Modül Haritası

```text
├── electron/
│   ├── main.js                   # Electron pencere yönetimi, güvenlik ve Linux dev fallback ayarları
│   └── preload.js                # Güvenli renderer köprüsü
├── src/
│   ├── app/
│   │   ├── layout.tsx            # Kök düzen, metadata ve viewport ayarları
│   │   └── page.tsx              # Ana çalışma alanı (3 sekme: 3D Kurulum, Baskı Plakaları, Parça Listesi)
│   ├── constants/
│   │   └── brickSpecs.ts         # Fiziksel mm ölçüleri, tuğla kataloğu (1x1..2x4) ve renk paletleri
│   ├── types/
│   │   └── brick.ts              # Tüm temel veri tipleri (FilamentColor, PlacedBrick, BuildLayer, BOMItem vb.)
│   ├── store/
│   │   └── useBrickStore.ts      # Merkezi Zustand store ve uçtan uca `runPipeline()` orkestratörü
│   ├── lib/                      # Çekirdek iş mantığı ve algoritmalar (UI'dan bağımsız saf modüller)
│   │   ├── imageProcessor.ts     # Arka plan silme, stud örnekleme, CIE Lab/CIEDE2000 renk eşleme, kenar yumuşatma
│   │   ├── voxelizer.ts          # 2B stud ızgarasını 5 farklı modda 3B voksel hacmine dönüştürme
│   │   ├── greedyMesher.ts       # Katman içi en büyük tuğla birleştirme & kenetlenme algoritması
│   │   ├── structuralIntegrity.ts# Katman bazlı taban desteği, çıkıntı ve kenetlenme analizi
│   │   ├── bomGenerator.ts       # Havada kalan parça desteği + Malzeme Listesi (BOM) oluşturma
│   │   ├── platePacker.ts        # 3D yazıcı tablası için 2B raf paketleme (Shelf Packing) algoritması
│   │   ├── brickGeometryFactory.ts# Gerçek içi boş, stud'lı ve alt tüplü 3D yazdırılabilir mesh üretimi
│   │   ├── stlExporter.ts        # Tabla parçalarını birleştirip Binary STL dosyası oluşturma
│   │   ├── sampleModels.ts       # Canvas ile prosedürel 3B Kupa, Ördek ve Kalp örnek modelleri üretimi
│   │   └── *.test.ts             # Saf algoritma birim testleri
│   └── components/
│       ├── ControlSidebar.tsx    # Sol ayar paneli (görsel yükleme, mod, palet, ölçü, tolerans, 180ms debounce)
│       ├── ColorCalibrationSection.tsx # Parlaklık/kontrast/doygunluk/sıcaklık, hazır profiller ve tekil renk eşleme
│       ├── InteractiveManual3D.tsx# R3F 3B sahne, kamera/D-pad gezinti, katman montaj animasyonu ve parça tepsisi
│       ├── LayerIntegrityBar.tsx # Alt katman kaydırıcısı, otomatik oynatma ve yapısal bütünlük raporu
│       └── PrintPlatesView.tsx   # Renk bazlı 2B baskı önizlemesi, STL ve tolerans test parçası indirme
```

---

## 3. Uçtan Uca İş Akışı (Pipeline)

Kullanıcı bir görsel yüklediğinde veya sol panelden herhangi bir ayarı değiştirdiğinde `ControlSidebar.tsx` içinde **180 ms debounce** ile `useBrickStore.runPipeline()` tetiklenir. Eşzamanlı ayar değişikliklerinin birbirini ezmesini önlemek için `latestPipelineRun` sayacıyla yarış durumu (race condition) koruması uygulanır.

```text
[2B Görsel / Örnek Model]
        │
        ▼ (1) imageProcessor.ts
  - Arka Plan Silme (Köşe BFS Flood-Fill)
  - Şeffaf Sınır Kırpma (Bounding Box Trim)
  - Hücre Örnekleme + Kalibrasyon + Dithering
  - Algısal Renk Eşleştirme (Akromatik/Hue Koruması + CIEDE2000)
  - Dinamik Kenar Yumuşatma
        │
        ▼  grid2D[y][x]: (string | null)[][]
        │
        ▼ (2) voxelizer.ts
  - 5 Hacimlendirme Modundan Biriyle 3B Genişletme
  - Opsiyonel Kaide (Baseplate) Ekleme
        │
        ▼  voxelGrid[y][z][x]: (string | null)[][][]
        │
        ▼ (3) greedyMesher.ts
  - Katman Katman 2x4..1x1 Parçalara Birleştirme
  - Çapraz Dikiş / Kenetlenme (Running Bond) Optimizasyonu
        │
        ▼  layers: BuildLayer[]
        │
        ├──► (4a) bomGenerator.ts: Havada kalan parça desteği (`resolveFloatingBricks`) + BOM
        ├──► (4b) structuralIntegrity.ts: Katman destek & kenetlenme raporu
        ├──► (4c) InteractiveManual3D.tsx: 3B sahne ve adım adım montaj
        └──► (4d) platePacker.ts + brickGeometryFactory.ts + stlExporter.ts: Baskı Tablaları & Binary STL
```

---

## 4. Çekirdek Algoritmaların Detaylı İncelemesi

### A. Görsel İşleme ve Akıllı Boyutlandırma (`src/lib/imageProcessor.ts`)

#### 1. Akıllı Hedef Genişlik (`getRecommendedTargetWidthStuds`)
Yüksek çözünürlüklü (1080p/4K) fotoğraflarda saf piksel sayısına bağlı ölçekleme yapıldığında model 80–128 stud genişliğe fırlayıp 400+ montaj adımı oluşturabiliyordu. Bunu önlemek için kırpılmış nesnenin en-boy oranına göre masaüstü ölçek hedefi belirlenir:
- Çok dikey nesneler (`aspectRatio < 0.65`): **24 stud**
- Dikey portre / kare / dengeli nesneler (`0.65 – 1.35`): **28 stud**
- Orta genişlik (`1.35 – 1.80`): **32 stud**
- Panoramik geniş (`> 1.80`): **36 stud**
- Kaynak görsel zaten küçük doğal piksel art ise (`12 <= width < recommended`), doğal piksel genişliği korunur. Kullanıcı dilerse manuel olarak 8–128 stud arasında değiştirebilir.

#### 2. Otomatik Arka Plan Silme (`removeSolidBackground`)
- Görselin 4 köşe pikseli kontrol edilir; en az 2 köşe zaten şeffafsa (`alpha < 128`) görselin şeffaf PNG olduğu varsayılır ve dokunulmaz.
- Aksi halde 4 köşenin ortalama RGB rengi arka plan referansı alınır.
- Tüm kenar piksellerden başlayan **BFS (Breadth-First Search) Flood-Fill** çalıştırılır ve Öklid RGB uzaklığı `tolerance = 28` içinde kalan bağlı dış pikseller şeffaflaştırılır. (İçerideki aynı renkli kapalı alanlara zarar vermez.)

#### 3. Şeffaf Sınır Kırpma ve Alt-Piksel Örnekleme (`trimTransparentBounds`, `getDominantOpaquePixel`)
- Görsel yalnızca opak pikselleri kapsayan en küçük dikdörtgene kırpılır.
- Y ekseni 3B koordinat sistemine uygun olarak **alttan üste** çevrilir (`sourceY = targetHeightStuds - 1 - gridY`).
- Her stud hücresi içine düşen kaynak pikseller `r >> 3 : g >> 3 : b >> 3` anahtarlı renk kovalarında toplanır.
- **Dinamik Kenar Yumuşatma (`edgeSmoothing`)** aktifken hücre merkezine yakın piksellere daha yüksek ağırlık verilir:
  $$\text{weight} = \alpha \cdot \left(0.5 + 0.5 \cdot e^{-\frac{d^2}{2r^2}}\right)$$
- Hücredeki opak piksel kapsama oranı **%18'in altındaysa** (`coverage < 0.18`), dış kenardaki yarı saydam hale kalıntıları yok sayılarak hayalet tuğlalar engellenir.

#### 4. Renk Kalibrasyonu ve Floyd–Steinberg Dithering
- `applyColorCalibration`: Sırasıyla **Parlaklık** (`brightness * 2.55`), **Kontrast** (standart 259 faktörü), **Doygunluk** (luma `0.2989R + 0.587G + 0.114B` üzerinden interpolasyon) ve **Sıcaklık** (`R += temp * 1.2`, `B -= temp * 1.2`) uygulanır.
- `calibration.dithering` açıksa kuantalama hatası komşu stud'lara **Floyd–Steinberg** katsayılarıyla (`7/16` sağ, `3/16` sol-alt, `5/16` alt, `1/16` sağ-alt) dağıtılır.

#### 5. Hibrit Algısal Renk Eşleştirme (`findNearestFilament`)
Salt Lab mesafesi bazen düşük doygunluklu grileri turkuaza veya gölgeli ten tonlarını koyu kahveye yaklaştırabildiği için çok aşamalı bir sınıflandırıcı kullanılır:
1. **Akromatik Koruma (`sat < 0.15 || chroma < 18`)**: Düşük doygunluklu piksellerin renkli palet öğelerine kayması engellenir; parlaklığa (`max`) göre kesin olarak **Beyaz** (`>= 190`), **Açık Gri** (`>= 110`), **Koyu Gri** (`>= 50`) veya **Siyah** atanır.
2. **Bölgesel Ton (Hue) Ayrımı**:
   - **Turkuaz / Camgöbeği (`155°–205°`, `sat >= 0.20`)** → `brick-medium-azure` / `pla-cyan`
   - **Mavi / Lacivert (`205°–260°`, `sat >= 0.18`)** → parlaklığına göre `brick-blue` veya `brick-dark-blue`
   - **Mor / İndigo (`260°–315°`, `sat >= 0.18`)** → `brick-dark-blue` / `brick-purple`
   - **Sıcak Tonlar (`15°–48°`, `R > G > B`)**: Gölgeli cilt tonlarının koyu saç kahvesine dönüşmesini önlemek için derin espresso gölgeleri (`R < 54`) **Kahverengi**, çok açık vurgular (`max >= 185 && g >= 165`) **Ten/Bej**, orta ve gölgeli ten tonları ise **Orta Nuga (`brick-medium-nougat`)** olarak eşlenir.
3. **CIEDE2000 Algısal Mesafe (`deltaE2000`, `kL = 2.0`)**: Diğer tüm pikseller CIE $L^*a^*b^*$ uzayına çevrilerek insan gözünün parlaklık (`kL=2`) ve renk farkı duyarlılığına göre en yakın palet rengine eşlenir.

#### 6. Dinamik Kenar Yumuşatma (`applyDynamicEdgeSmoothing`)
- Izgara oluşturulduktan sonra 4 ortogonal komşusu incelenir:
  - Hiç komşusu olmayan tek stud'lık izole gürültü pikselleri temizlenir.
  - 3 veya 4 komşusu aynı renkte olan tek hücrelik iç çentikler/delikler o renkle doldurulur.

#### 7. Görselden Akıllı Palet Çıkarımı (`extractImagePalette`)
`ADAPTIVE` palet seçildiğinde tüm opak pikseller (`alpha >= 160`) 3-bit kovalara gruplanır, baskın ağırlığa göre sıralanır ve `deltaE2000 >= 12.0` eşiğiyle birbirinden görsel olarak yeterince farklı en fazla `maxColors` adet renk seçilir.

---

### B. 3B Hacimlendirme (`src/lib/voxelizer.ts`)

`extrudeGridTo3DVoxels`, `grid2D` (Y × X) ızgarasını `voxelGrid[y][z][x]` 3B dizisine dönüştürür. `addBaseplate` seçiliyse `y = 0` katmanına tüm X/Z alanını kaplayan kaide eklenir ve model her yandan 1 stud içeri hizalanır.

5 hacimlendirme modu desteklenir:
1. **`CHARACTER_VOXEL` (Karakter & Figür — Varsayılan)**:
   - `compute2DDistanceTransform()` ile 2 geçişli Chamfer mesafe dönüşümü (ortogonal `+1`, diyagonal `+1.414`) hesaplanır.
   - Her pikselin silüet sınırına uzaklığına bağlı olarak Z derinliği `depthFraction = 0.85 + 0.15 * sin(normD * PI / 2)` formülüyle hesaplanır. Böylece ince uzuvlar, eller veya silahlar dahi en az **%85–%100 kalınlıkta**, içi tamamen dolu ve sağlam üretilir.
2. **`SCULPTED_ROUND` (Yuvarlak / Organik Heykel)**:
   - Aynı 2B mesafe dönüşümü kullanılarak kenarlardan merkeze doğru $\sqrt{1 - (1 - \text{normD})^2}$ dairesel eğrisiyle çift taraflı bombeli hacim oluşturulur (minimum %18 kalınlık).
3. **`CUP_REVOLVE` (Kupa / Bardak — Silindirik 3B)**:
   - Satır segmentlerini (`findRowRuns`) analiz ederek gövde ve yan kulpu global medyan sınırlarla birbirinden ayırır (kulpun gövdeye bitişik olduğu satırlarda dahi dairesel yarıçap korunur).
   - Gövde X-Z düzleminde eliptik/dairesel silindir olarak döndürülür. `isHollow` aktifken alt %12 taban katmanı hariç iç yarıçap boşaltılarak gerçek bir kap/kupa haznesi elde edilir.
   - Yan kulp `sqrt(1 - u^2)` kesitiyle yuvarlatılır ve mekanik tutunma için gövdeye doğru **1 stud ankraj** ile bağlanır.
4. **`BAS_RELIEF` (3B Rölyef)**:
   - Arka yüz `z = 0` düzleminde düz bırakılır, ön yüz mesafe dönüşümüne göre öne doğru kabartılır.
5. **`FLAT_EXTRUDE` (2.5D Plaka)**:
   - Her opak hücre tüm `depthStuds` boyunca sabit kalınlıkla uzatılır.

---

### C. Açgözlü Parça Birleştirme — Greedy Meshing (`src/lib/greedyMesher.ts`)

`voxelGridToBuildLayers`, 3B voksel ızgarasını fiziksel tuğla kataloğuna (`2x4`, `2x3`, `2x2`, `1x4`, `1x3`, `1x2`, `1x1` ve 90° döndürülmüş halleri) dönüştürür.

Her katmanda (`y = 0..height-1`) ziyaret edilmemiş her dolu hücre `(x, z)` için `findBestCandidate` tüm parça varyantlarını dener ve aşağıdaki puanlama fonksiyonuyla en iyisini seçer:

$$\text{Score} = (\text{area} \times 100) + \text{bridgeBonus} + \text{depthBonus} + \text{orientationPriority}$$

- **`area * 100`**: Küçük parçalara bölünmeyi önlemek için her zaman mümkün olan en büyük yapısal tuğlayı (2x4, 2x3, 2x2, 1x4) önceliklendirir.
- **`bridgeBonus`**: Eğer tuğla alt katmanda 2 veya daha fazla farklı tuğlanın üzerine oturuyorsa (`bridgedBricksCount > 1`), her köprülenen parça için `+15` puan alarak dikişlerin kilitlenmesini sağlar.
- **`depthBonus`**: İki stud derinliğindeki bloklara (`depthStuds > 1`) `+25` puan ekler.
- **`orientationPriority`**: Çift katmanlarda (`y % 2 === 0`) yatay, tek katmanlarda dikey yönelimi (`+10`) tercih ederek duvar örme mantığıyla (running bond) katmanlar arası sağlam kenetlenme oluşturur.

---

### D. Destek Kolonları, Malzeme Listesi ve Yapısal Bütünlük

1. **Havada Kalan Parça Desteği (`src/lib/bomGenerator.ts` → `resolveFloatingBricks`)**:
   - `autoSupportFloating` açıksa üst katmandan aşağıya doğru (`y = length-1 .. 1`) `!isSupported` işaretli tuğlaların altına zemine veya ilk dolu alt tuğlaya kadar otomatik olarak `1x1` destek sütunları ekler.
2. **Malzeme Listesi (`generateBOM`)**:
   - Yönelimden bağımsız (`min × max`, örn. `4x2` → `2x4`) parça tiplerini renk bazında toplar ve Türkçe alfabetik renk sırası + büyükten küçüğe alan sırasıyla listeler.
3. **Yapısal Bütünlük Analizi (`src/lib/structuralIntegrity.ts` → `analyzeLayerIntegrity`)**:
   - Seçili katmanı bir alt katmanla stud bazında karşılaştırarak her parça için şu metrikleri hesaplar:
     - `isFloating`: Altında 0 destek stud'ı varsa (`CRITICAL`).
     - `isOverhang`: Kısmen destekleniyorsa (`WARNING`).
     - `isInterlocked`: Alt katmandaki en az 2 farklı tuğlayı birbirine bağlıyorsa.
   - Katman genel destek yüzdesi ve kenetlenme oranını raporlar.

---

### E. 3D Yazıcı Fiziksel Geometrisi, Tabla Yerleşimi ve Binary STL Üretimi

1. **Fiziksel Ölçüler (`src/constants/brickSpecs.ts`)**:
   - Stud aralığı (`STUD_PITCH_MM`): **8.0 mm**
   - Tuğla yüksekliği (`BRICK_HEIGHT_MM`): **9.6 mm**
   - Stud çapı / yüksekliği: **4.8 mm / 1.7 mm**
   - Duvar kalınlığı (`WALL_THICKNESS_MM`): **1.5 mm**
   - Parça arası boşluk (`INTER_BRICK_CLEARANCE_MM`): **0.2 mm**
2. **Üç Boyutlu Yazdırılabilir Geometri (`src/lib/brickGeometryFactory.ts`)**:
   - Gerçek içi boş tuğla geometrisi üretir: 4 yan duvar, üst kapak plakası (`1.6 mm`), üst stud silindirleri (24 segment) ve `>= 2x2` parçalarda alt kavrama tüpleri (`6.51 mm` çap, `8.0 mm` yükseklik).
   - Kullanıcının ayarladığı **`studToleranceMm`** (0.00–0.25 mm) değeri, 3D yazıcının yatay genleşmesini telafi etmek üzere stud ve alt tüp yarıçaplarından düşülür. Oluşturulan geometriler `${width}x${depth}:${tolerance}` anahtarıyla önbellekte tutulur.
3. **2B Tabla Paketleme (`src/lib/platePacker.ts` → `packBOMIntoPlates`)**:
   - Parçaları renklerine göre gruplar, alanlarına göre büyükten küçüğe sıralar ve `5 mm` kenar güvenlik payı bırakarak **Shelf Packing (Raf Paketleme)** algoritmasıyla yazıcı tablalarına (`bedWidthMm × bedDepthMm`) sığdırır. Sığmayan satırlarda yeni rafa, taşan tablalarda yeni tablaya geçer.
4. **STL Dışa Aktarım (`src/lib/stlExporter.ts`)**:
   - Bir baskı tablasındaki tüm tuğlaları tek bir `BufferGeometry` içinde birleştirir, 3D yazıcı Z-yukarı koordinatına (`rotateX(Math.PI / 2)`) döndürür ve `STLExporter` ile doğrudan dilimleyicilere (Bambu Studio, PrusaSlicer, Cura) aktarılabilen **Binary STL** üretir.
   - Ayrıca baskı öncesi geçme sıkılığını test etmek için 2 adet `2x2` tuğladan oluşan **`exportCalibrationPairSTL`** tolerans test dosyası da indirilebilir.

---

## 5. Arayüz ve Etkileşim Mimarisi

- **Sol Kontrol Paneli (`ControlSidebar.tsx` & `ColorCalibrationSection.tsx`)**:
  - Hızlı örnek modeller (3B Kupa, Ördek, Kalp) veya sürükle-bırak görsel yükleme.
  - 5 farklı 3B hacimlendirme modu ve kupa içi boşaltma seçeneği.
  - 3 palet türü (*Klasik Tuğla Paleti*, *Görselden Akıllı Renkler*, *3D Yazıcı Filamentleri PLA*).
  - Canlı renk kalibrasyonu, tek tık önayarlar (*Otomatik İyileştir, Canlı, Net, Sıcak, Soğuk*) ve modelde kullanılan her rengi başka bir tuğla/filament rengine yeniden eşleme (*Color Remapping*).
  - Akıllı genişlik optimizasyonu (**⚡ Akıllı Optimize Et**) ve hızlı boyut önayarları (`24 / 28 / 36 stud`).
- **3B Etkileşimli Kılavuz (`InteractiveManual3D.tsx` & `LayerIntegrityBar.tsx`)**:
  - `Yığılmalı`, `Tek Kesit` ve `Alt Hayalet` katman görünüm modları.
  - Sağdaki parça tepsisinden tek tıkla veya sürükle-bırak ile tuğla takma; takılan parçalar yukarıdan aşağı sönümlü (`THREE.MathUtils.damp`) animasyonla yerine oturur.
  - Kamera açı önayarları (*3B Açılı, Üst, Ön, Yan*), Döndür/Kaydır mod geçişi ve yakınlaştırma/pan/katmana odaklanma D-pad kontrolleri.
  - Yapısal bütünlük renk modu (Sağlam=Yeşil, Çıkıntı=Turuncu, Desteksiz=Kırmızı) ve otomatik katman oynatma (`0.5x / 1x / 2x`).
- **Baskı Plakaları (`PrintPlatesView.tsx`) & Parça Listesi**:
  - Her renk/tabla için üstten 2B yerleşim önizlemesi ve tek tıkla Binary STL indirme.

---

## 6. Geliştirme ve Test Komutları

```bash
# Bağımlılıkları kur
npm install

# Web geliştirme sunucusunu başlat (Port 3000)
npm run dev

# Production derleme & Lint kontrolü
npm run build
npm run lint

# Saf algoritma birim testlerini çalıştır (17 test)
npx --yes tsx --test src/lib/greedyMesher.test.ts src/lib/structuralIntegrity.test.ts src/lib/colorCalibration.test.ts src/lib/voxelizer.test.ts

# Masaüstü (Electron) geliştirme ve paketleme
npm run electron:dev
npm run electron:build
```
