# Brick'kitchen — Yerel Python Masaüstü Uygulaması (Linux & Windows)

Fotoğraflardan veya piksel çizimlerden 3D yazıcıda basılabilir parçalı brick veya tek parça (monolitik) 3B STL modelleri üreten Türkçe masaüstü uygulaması.

## Kurulum ve Çalıştırma

### Linux
```bash
chmod +x run_linux.sh
./run_linux.sh
```
*(Ubuntu/Debian sistemlerde Tkinter eksikse: `sudo apt install python3-tk`)*

### Windows
`run_windows.bat` dosyasına çift tıklamanız yeterlidir.

## Otomatik Testleri Çalıştırma
```bash
python3 -m unittest discover -s tests -v
```
