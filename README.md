# Brick'kitchen — Yerel Python 3D Brick & Baskı Stüdyosu

Linux ve Windows'ta tamamen yerel, hesapsız ve CPU dostu çalışan; fotoğraflardan veya piksel çizimlerden 3D yazıcıda basılabilir **parçalı brick** ve **tek parça (monolitik)** 3B STL modelleri üreten Türkçe masaüstü uygulaması.

## Öne Çıkan Özellikler
- **Akıllı Çift Boru Hatlı Görsel Motoru:** Şeffaf PNG/çizim görselleri ile gerçek kamera fotoğraflarını otomatik ayırır; en-boy oranını korur, etkileşimli kırpma (crop) sunar ve 32 renkli otantik LEGO/PLA paletini nötr ton (beyaz/gri/siyah) korumasıyla eşler.
- **Eşik Değerli (Thresholded) Geçiş Yumuşatma:** Gerçek fotoğraflarda kenar silueti histerezis filtresi ve LAB geçiş eşiğiyle gürültüyü temizler, göz ve ana hat gibi yüksek kontrastlı detayları korur.
- **İki Farklı 3B Hacim Profili + Çok Açılı Gerçek 3B (Visual Hull):** Tek görselden Yumuşak Hacim veya Kübik Blok figürler üretir; isteğe bağlı kendi yerel Gemini API anahtarınızla **Ön + Yan + Arka** çok açılı çizim üretip gerçek 3B kesişim hacmi çıkarabilir.
- **Çift Yönlü 32 Renkli Piksel Editör:** Kalem, silgi (sağ tık), boya kovası, damlalık, ayna simetrisi, geri/ileri al ve şeffaf PNG dışa aktarma.
- **Mod A (Parçalı Brick) & Mod B (Tek Parça) STL + Yazıcı Önizleme:** Renk bazlı stud'lu brick tablaları + CSV parça listesi, yalnızca Tek Parça modunda aktif olan havada kalan parça desteği ve 3B yazıcı tablası önizleme ekranı.

## Kurulum ve Çalıştırma

### Linux
```bash
chmod +x run_linux.sh
./run_linux.sh
```
*(Ubuntu/Debian sistemlerde eksikse: `sudo apt install python3-tk python3-venv python3-pip`)*

### Windows
`run_windows.bat` dosyasına çift tıklamanız yeterlidir.

*(Manuel kurulum için: `python3 -m pip install -r brick_kitchen/requirements.txt && python3 main.py`)*

## Otomatik Testleri Çalıştırma
```bash
python3 -m unittest discover -s tests -v
```
