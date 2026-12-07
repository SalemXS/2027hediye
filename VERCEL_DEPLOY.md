# Vercel yayın kurulumu

Bu proje Vercel'de Vite statik çıktısı, `api/` altındaki Node.js Functions ve kalıcı Neon Postgres ile çalışır. Yerel SQLite dosyası yayın ortamında kullanılmaz.

## 1. Projeyi Vercel'e bağla

Git deposunu Vercel'e içe aktar. `vercel.json` Vite derlemesini, `dist` çıktı klasörünü ve Frankfurt (`fra1`) Function bölgesini tanımlar.

## 2. Neon Postgres ekle

Vercel Dashboard içindeki Marketplace bölümünden Neon entegrasyonunu projeye ekle. Mümkünse Frankfurt bölgesini seç. Entegrasyon projeye `DATABASE_URL` ortam değişkenini ekler.

## 3. Ortam değişkenini yerel kurulum için çek

```powershell
npx vercel link
npx vercel env pull .env.development.local --environment=production
```

## 4. İlk veriyi Neon'a kur

Var olan yerel veritabanından katılımcıları, kod hash’lerini, eşleşmeleri ve varsa açılma durumlarını aktar:

```powershell
npm run init-vercel-db -- --sqlite .data/gift-draw.sqlite
```

SQLite dosyası yerelde kalır ve mevcut oturumlar taşınmaz. Yerel veritabanı yoksa `--file` ile Git dışında tutulan, `name`, `code`, `recipient` ve `image` alanlarını içeren özel kurulum JSON’u kullanılabilir. JSON kaynaklı kodlar aktarılmadan önce `scrypt` ile hash’lenir.

## 5. Yayınla

```powershell
npx vercel --prod
```

Yayın sonrası `/api/health` adresi `{ "ok": true }` döndürmelidir. Aynı kişisel kodla farklı tarayıcıdan giriş yaparak kalıcı sonuç davranışını doğrula.

> Neon veritabanı oluşturulduktan sonra bölgesi değiştirilemez. Düşük gecikme için Vercel Function ve Neon bölgelerini birbirine yakın tut.
