# Orbitry: mobil uygulamalar için açık kaynak Growth OS

> Çalışma adı: **Orbitry**. İsim önerileri ve gerekçesi en altta.
> Tarih: 2026-12-07. Durum: taslak plan, kod yok.

---

## 1. Neyi çözüyoruz?

Küçük ve orta ölçekli bir mobil uygulama sahibi (indie dev, 2–20 kişilik stüdyo) bugün aynı anda 8–12 ayrı aracı açık tutuyor:

| İş | Bugün kullanılan araç |
|---|---|
| Store metrikleri | App Store Connect, Google Play Console, Appfigures |
| Gelir / abonelik | RevenueCat, Adapty, Superwall |
| Attribution | AppsFlyer, Adjust, Singular, SKAN |
| Ürün analitiği | Firebase, PostHog, Amplitude, Mixpanel |
| Reklam | Meta Ads, Google Ads (App Campaigns), Apple Ads, TikTok Ads |
| Organik video / sosyal | TikTok, Reels, Shorts → Postiz / Buffer / elle |
| ASO | AppTweak, Sensor Tower, Astro |
| Yorumlar | Store panelleri, AppFollow |

**Sorun 1: veri dağınık.** "Bu hafta Meta'ya 500$ harcadım, bu kaç trial ve kaç ödeme getirdi?" sorusunun cevabı 4 ayrı panelde duruyor. Kimse ROAS'ı kampanya → install → trial → ödeme zinciri boyunca tek ekranda görmüyor (MMP'ler kısmen gösteriyor ama pahalı).

**Sorun 2: aksiyon dağınık.** Analiz bir yerde, kampanya açma başka yerde, video paylaşma başka yerde. Döngü kopuk.

**Sorun 3: agent'lar bağlanamıyor.** Pipeboard gibi araçlar agent'a sadece reklam platformunu bağlıyor. Agent harcamayı görüyor ama gelir verisini (RevenueCat), store verisini ve organik içeriği görmüyor, o yüzden doğru karar veremiyor.

**Çözüm:** Uygulamanın tüm yaşam döngüsünü (launch → acquire → monetize → retain → re-engage) tek bir veri modelinde birleştiren, **self-host edilebilen**, **API-first ve MCP-native** bir kontrol paneli. Panel insan için, MCP ve REST agent için.

> Tek cümle: *"Uygulamanın için Postiz + Pipeboard + Appfigures + mini-MMP, açık kaynak ve agent'a hazır."*

---

## 2. Rakip haritası

| Ürün | Ne yapıyor | Açık kaynak? | Bizden farkı |
|---|---|---|---|
| **Pipeboard** | Meta / Google / TikTok Ads için hosted MCP. Meta MCP'si açık kaynak. Ücretsiz plan var, ücretli $29.99/ay'dan başlıyor (3. parti kaynağa göre). | Kısmen (meta-ads-mcp) | Sadece reklam. Gelir, store, organik video yok. Uygulamaya özel değil. |
| **Postiz** | 30+ ağa sosyal içerik zamanlama, AI içerik, public API, n8n/Make. AGPL-3.0, self-host'ta özellik kısıtı yok. | Evet (AGPL) | Sadece organik sosyal. Reklam, uygulama metrikleri, attribution yok. **Model olarak örnek alınmalı.** |
| **Hardal** | Cookieless, server-side analitik ve veri platformu. Web + iOS + Shopify attribution, kampanya attribution paneli. ~$249/ay. | Hayır | E-ticaret odaklı CDP. Kampanya yönetimi ve içerik yok. Bizim "attribution" modülümüz için referans. |
| **Appfigures** | Store metrikleri, gelir, yorumlar. 2026'da CLI ve MCP server ekledi. | Hayır | Sadece okuma. Kampanya ya da içerik aksiyonu yok. |
| **AppTweak** | ASO, pazar istihbaratı, Apple Ads. Mart 2026'da ASO ve Apple Ads AI agent'ları ekledi. | Hayır | Pahalı, kurumsal, ASO merkezli. |
| **Superapp Selfdrive** | iOS uygulamalar için "growth agent": Apple Ads, ASO, SEO içerik, creator kampanyaları, onay kapılarıyla. | Hayır | **En yakın rakip konsepti.** Kapalı, iOS odaklı, kendi agent'ı (agent'ını sen getiremiyorsun). |
| **Appvertiser AI** | Agentic UA + ASO ajansı/hizmeti | Hayır | Hizmet, ürün değil. |
| **RevenueCat / Adapty** | Abonelik altyapısı ve gelir analitiği | SDK'lar açık | Bizim için rakip değil, **veri kaynağı**. |
| **AppsFlyer / Adjust / Singular** | MMP, attribution | Hayır | Pahalı. Bizde "MMP lite" + bunlara konnektör olacak. |
| **Ayrshare / upload-post / Blotato** | Sosyal paylaşım API'leri | Hayır | Altyapı. Bizim publish katmanımızın alternatifi. |

### Rakibimiz var mı?
Parça parça var, bütün olarak yok. Bulabildiğim kadarıyla şu üçünü birden yapan bir ürün yok:

1. **Açık kaynak ve self-host** (Postiz modeli),
2. **Uygulamaya özel uçtan uca veri modeli** (reklam harcaması → install → trial → gelir → retention),
3. **Agent'ını kendin getir (MCP)** + **aksiyon alabilme** (kampanya aç, bütçe değiştir, video paylaş).

Superapp Selfdrive konsept olarak en yakın olanı ama kapalı ve kendi agent'ını dayatıyor. Bizim konumumuz: **"agent'ın beyni sende kalsın, biz eller ve gözleriz."**

---

## 3. Platform API erişimi: gerçekte ne kadar izin veriyorlar?

Bu bölüm projenin kaderini belirliyor. Kilit fikir şu:

> **Self-host kullanıcı kendi developer app'ini getirir (BYO credentials).** Kendi reklam hesabını yöneten bir uygulama çoğu platformda **App Review'a girmeden** düşük tierda çalışabiliyor. Yorucu onay süreçlerini sadece **Orbitry Cloud** (bizim hosted sürümümüz) için bir kez yapıyoruz. Postiz de aynı modelle çalışıyor.

### 3.1 Reklam / kampanya platformları

| Platform | Erişim modeli | Kendi hesabın için | Başkasının hesabı için (Cloud) | Not |
|---|---|---|---|---|
| **Meta Marketing API** | 4 Mayıs 2026'dan beri "Marketing API Access Tier": **Limited Access** (eski Standard) ve **Full Access** (eski Advanced) | Limited Access yeter (`ads_read`, `ads_management`) | Full Access için App Review gerekiyor. Eşik 1.500'den **500 API çağrısı / 15 gün**e indi, düşük hata oranı şart. | Kampanya, ad set, ad, creative, insights, custom audience: hepsi var. Instagram yayınlama da Graph API üzerinden (sadece Business/Creator hesaplar). |
| **Google Ads API** | Explorer → Basic → Standard. **Developer token'lar 9 Eylül 2026'da kalktı**, erişim artık Google Cloud projesine veriliyor, Basic/Standard için marka doğrulaması gerekiyor. | Explorer ~2.880 işlem/gün (test için yeterli), Basic 15.000/gün | Standard (sınırsız) için RMF (Required Minimum Functionality) incelemesi, birkaç gün ile birkaç hafta sürebiliyor | App Campaigns (UAC) API'den yönetilebiliyor ama kreatif kontrolü kısıtlı (asset bazlı). |
| **Apple Ads** | OAuth 2. **Campaign Management API v5, 26 Ocak 2027'de kapanıyor.** Yeni "Apple Ads Platform API" Yaz 2026'da geldi. | Kendi org'un için API kullanıcısı oluşturabiliyorsun | 3. parti platform olarak `ads-registration@group.apple.com` ile kayıt gerekiyor | **Direkt yeni Platform API'ye yazılmalı**, v5'e yazmak boşa emek. |
| **TikTok Ads (API for Business)** | Business Center + developer app → review | App review birkaç gün ile 2 hafta | Yüksek hacim için iş doğrulaması + veri güvenliği denetimi (3. parti kaynak) | TikTok for Developers ≠ TikTok for Business. Reklam API'si ikincisinde. |
| Snap, Unity, AppLovin, Mintegral | Faz 3+ | | | Oyun uygulamaları için önemli, sonra. |

### 3.2 İçerik / video yayınlama

| Platform | Durum | Risk |
|---|---|---|
| **TikTok Content Posting API (Direct Post)** | Audit'ten geçmeyen app'in **tüm postları private** kalıyor, 24 saatte en fazla 5 kullanıcı paylaşabiliyor. Creator başına günde ~15 post limiti var (tüm API client'larda ortak). | En büyük engel. Self-host kullanıcı kendi app'ini audit'e sokmak zorunda; alternatif olarak "draft/inbox upload" moduyla gönderip kullanıcının telefondan yayınlaması. |
| **Instagram Reels** | Graph API, Business/Creator hesap + Meta App Review | Orta |
| **YouTube Shorts** | YouTube Data API v3 upload. Varsayılan kota düşük, kota artışı için audit. | Orta |
| X, LinkedIn, Threads, Bluesky… | **Postiz entegrasyonu** ile çözülür, sıfırdan yazmıyoruz | Düşük |

**Karar:** Sosyal publish için tekerleği yeniden icat etmiyoruz. İki mod sunuyoruz:
- **Native mod:** TikTok, Reels ve Shorts için kendi konnektörümüz (uygulama tanıtım videosu ana iş akışı olduğu için).
- **Postiz köprüsü:** Kullanıcının Postiz instance'ı (self-host veya cloud) varsa, public API'si üzerinden geri kalan 30+ ağa dağıtım.

### 3.3 Veri kaynakları (okuma)

| Kaynak | API | Not |
|---|---|---|
| App Store Connect | Analytics Reports API (toplu export) + Sales/Finance reports | Rapor tipini ilk kez istemek için **Admin rolü** gerekiyor. Veriler UI ile tutarsız olabiliyor (forumlarda boş instance, 500 hatası, crash sayısı farkı şikayetleri var). Raporlar gecikmeli (T+1/T+2). |
| Google Play | Play Developer Reporting API (vitals) + GCS'teki aylık/günlük raporlar + Android Publisher API (yorumlar, listing) | Install metrikleri GCS bucket export'unda. |
| RevenueCat | REST API v2 + webhooks | Gelir için birincil kaynak. Webhook ile gerçek zamanlı. |
| Adapty, Superwall | Webhook / export | Faz 2 |
| AppsFlyer | Pull API (aggregate + raw). Raw için Pull API aboneliği gerekiyor. | Rate limit var, tarih bazlı chunk'lanmalı. |
| Adjust, Singular | Report Service API | Faz 2 |
| PostHog, Amplitude, Mixpanel, Firebase/GA4 | Export / query API'leri, BigQuery | Retention ve funnel için. GA4 için BigQuery export en temizi. |

### 3.4 Gerçekçi sonuç
- **Okuma (analitik):** neredeyse her yerde açık, sorunsuz.
- **Reklam yazma (kampanya açma/düzenleme):** Meta, Google ve Apple'da kendi hesabın için rahat. Cloud için Meta Full Access ve Google Standard onayları gerekiyor, aylar sürmez ama planlanmalı.
- **Video yayınlama:** TikTok audit'i en zor kapı. MVP'de "draft'a gönder" ile başlamak gerekiyor.

---

## 4. Ürün modülleri

```
                 ┌──────────────────────────────────────────┐
  İnsan  ──────▶ │  Web Dashboard (Next.js)                 │
                 ├──────────────────────────────────────────┤
  Agent  ──────▶ │  MCP Server  │  REST API  │  Webhooks    │
  (Claude,       ├──────────────────────────────────────────┤
   Cursor, n8n)  │  Core: Apps · Metrics · Campaigns ·      │
                 │  Content · Experiments · Approvals ·     │
                 │  Audit Log · Budgets/Guardrails          │
                 ├──────────────────────────────────────────┤
                 │  Connector SDK (okuma + yazma adaptörleri)│
                 └──────────────────────────────────────────┘
                   │ Meta │ Google │ Apple │ TikTok │ ASC │ Play │
                   │ RevenueCat │ AppsFlyer │ PostHog │ Postiz │ …
```

### M1. App Hub
- Bir "App" = iOS bundle + Android package + store listing'ler + bağlı hesaplar.
- Çoklu uygulama, çoklu workspace, takım rolleri.

### M2. Unified Metrics (kalbimiz)
- Günlük normalize metrik tablosu: `date × app × platform × country × source × campaign` → impressions, clicks, spend, installs, trials, conversions, revenue, refunds, DAU, retention D1/D7/D30.
- **Blended ROAS ve CAC:** reklam harcaması (Meta/Google/Apple/TikTok) + gelir (RevenueCat) + install (store) tek grafikte.
- Attribution: MMP varsa ondan al. Yoksa "MMP-lite" kullan: SKAN postback'leri, Google Play Install Referrer, UTM / deep link, ve bizim hafif SDK'mız (faz 3).
- Anomali uyarıları: "Meta CPI dün %40 arttı", "TR'de trial→paid düştü".

### M3. Campaign Manager
- Tüm ağlarda tek arayüzle kampanya oluşturma, düzenleme, durdurma, bütçe değiştirme.
- **Kampanya şablonları:** "Yeni ülke launch'ı", "Retargeting", "Apple Ads brand defense".
- Kreatif kütüphanesi: video ve görselleri bir kez yükle, platform formatlarına otomatik uyarla (9:16, 1:1, 4:5).
- **Kurallar:** "CPI > $3 ise ad set'i durdur", "ROAS D7 > 1.2 ise bütçeyi %20 artır" (cron + kural motoru).

### M4. Content Studio (organik video)
- Takvim, kuyruk, çoklu hesap.
- TikTok, Reels ve Shorts native; geri kalanı Postiz köprüsünden.
- Video şablonları (Remotion ile): app ekran kaydı + hook metni + altyazı → otomatik varyasyonlar.
- Organik post performansını aynı metrik tablosuna yazıyoruz (organik → install korelasyonu).

### M5. Store & ASO
- Yorum toplama, sentiment, AI cevap taslağı ve onaydan sonra cevap gönderme (ASC ve Play API'leri yorumlara cevap vermeye izin veriyor).
- Keyword sıralama takibi (faz 3, veri kaynağı pahalı, belki 3. parti entegrasyon).
- Listing ve screenshot sürüm geçmişi, Custom Product Pages ve Play store listing experiment takibi.

### M6. Lifecycle / Experiments
- Paywall ve fiyat deneylerinin sonuçlarını içe al (RevenueCat Experiments, Superwall).
- Release takibi: hangi sürüm ne zaman çıktı, metrikler grafikte release marker olarak görünsün.
- Push ve re-engagement entegrasyonları (OneSignal, Customer.io) faz 3.

### M7. Agent Layer (MCP + API Keys) — farklılaşma noktamız
Ayrıntısı 6. bölümde.

---

## 5. Mimari

### Stack önerisi
| Katman | Seçim | Neden |
|---|---|---|
| Dil | **TypeScript** her yerde | Katkıcı havuzu geniş, MCP SDK olgun, Postiz ile aynı ekosistem |
| Monorepo | pnpm + Turborepo | |
| Web | Next.js (App Router) + shadcn/ui + Tremor/Recharts | |
| API | Hono veya NestJS (REST + OpenAPI üretimi) | OpenAPI'den MCP tool'ları ve SDK otomatik üretilebilir |
| DB | **Postgres** (operasyonel) + metrikler için **TimescaleDB** eklentisi veya ClickHouse (opsiyonel) | Self-host basit kalsın: varsayılan tek Postgres |
| Kuyruk/Job | BullMQ + Redis (veya pg-boss ile Redis'siz mod) | Sync job'ları, publish kuyruğu, kural motoru |
| Video | Remotion + ffmpeg worker | Şablon video üretimi |
| Storage | S3 uyumlu (MinIO self-host) | Kreatifler |
| Auth | Better Auth / Lucia + OAuth (insan), API key + OAuth 2.1 (MCP) | |
| Secrets | Platform token'ları DB'de envelope encryption (KMS veya `MASTER_KEY`) | |
| Deploy | `docker compose up` tek komut + Helm chart + Railway/Coolify şablonları | Postiz'in başarısının yarısı kolay kurulum |

### Repo yapısı
```
orbitry/
├─ apps/
│  ├─ web/              # Next.js dashboard
│  ├─ api/              # REST API + OpenAPI
│  ├─ mcp/              # MCP server (streamable HTTP + stdio)
│  └─ worker/           # sync, publish, rules, video render
├─ packages/
│  ├─ core/             # domain modelleri, servisler
│  ├─ db/               # Drizzle şeması + migration'lar
│  ├─ connector-sdk/    # Connector interface'i, test harness
│  ├─ connectors/
│  │   ├─ meta-ads/  google-ads/  apple-ads/  tiktok-ads/
│  │   ├─ app-store-connect/  google-play/
│  │   ├─ revenuecat/  appsflyer/  posthog/
│  │   └─ tiktok-content/  youtube/  instagram/  postiz/
│  ├─ metrics/          # normalizasyon, ROAS/LTV hesapları
│  ├─ sdk-js/           # public API client
│  └─ ui/
├─ docker/
└─ docs/
```

### Connector SDK sözleşmesi (en önemli soyutlama)
```ts
interface Connector {
  id: 'meta-ads' | 'google-ads' | ...;
  auth: OAuthConfig | ApiKeyConfig;
  capabilities: ('read:metrics' | 'write:campaigns' | 'publish:video' | ...)[];

  sync(ctx, range): AsyncIterable<NormalizedRecord>;   // okuma
  actions?: Record<string, ActionDef>;                // yazma: createCampaign, pauseAdSet...
  webhooks?: WebhookHandler;                          // RevenueCat vb.
}
```
Topluluk yeni konnektörü bu interface ile ekler. Her `ActionDef` zod şemasıyla tanımlanır ve aynı tanım hem REST hem MCP tool'u olarak otomatik açılır.

---

## 6. Agent katmanı: MCP + API key

### Erişim
- **API key'ler:** workspace bazlı, scope'lu (`metrics:read`, `campaigns:write`, `content:publish`, `budget:spend`), app bazlı kısıtlanabilir, son kullanma tarihli.
- **MCP:** remote streamable HTTP (`https://<host>/mcp`) + OAuth 2.1 (Claude ve diğer istemcilerde "connector" olarak eklenebilir). Lokal kullanım için `npx @orbitry/mcp` stdio modu.
- **CLI:** `orbitry` (Pipeboard'un yaptığı gibi Claude Code ve Codex için).

### Tool tasarımı (az ama güçlü)
| Tool | Ne yapar |
|---|---|
| `list_apps`, `get_app_overview` | Uygulamalar ve son 7/30 günlük özet KPI'lar |
| `query_metrics` | Normalize tabloda esnek sorgu (boyutlar, metrikler, filtre) |
| `explain_change` | "Dün neden install düştü?" için ön-hesaplanmış kırılım analizi |
| `list_campaigns`, `get_campaign_performance` | Tüm ağlarda tek şema |
| `draft_campaign` → `submit_campaign` | **İki aşamalı:** taslak oluştur, insan onayı veya bütçe kuralı geçerse yayına al |
| `update_budget`, `pause_entity` | Guardrail'lerle sınırlı |
| `upload_creative`, `generate_video_variants` | |
| `schedule_post`, `list_scheduled_posts` | |
| `list_reviews`, `draft_review_reply` | |
| `create_rule` | Otomasyon kuralı tanımla |

### Güvenlik ve guardrail'ler (para harcayan bir agent için şart)
- **Approval queue:** harcama artıran her aksiyon varsayılan olarak "pending approval" olur. Dashboard, Slack veya e-postadan onaylanır.
- **Bütçe tavanları:** workspace, app ve gün bazında max spend; agent bunun üstüne çıkamaz.
- **Dry-run modu:** her yazma aksiyonu `dry_run: true` ile ne değişeceğini diff olarak döner.
- **Audit log:** kim (insan ya da hangi API key/agent), ne zaman, neyi değiştirdi, önceki ve sonraki değer. Geri alınabilir aksiyonlar için "revert".
- **Rate limit koruma:** platform kotalarını (Meta, Google) merkezi olarak yöneten token bucket. Agent döngüye girse bile hesap banlanmaz.

---

## 7. Veri modeli (çekirdek)

```
workspace ─< member
workspace ─< app ─< app_platform (ios/android, bundle_id, store_id)
workspace ─< connection (provider, encrypted_credentials, scopes, status)
app ─< ad_account_link >─ connection
ad_account ─< campaign ─< ad_group ─< ad ─< creative_ref
creative (asset, variants, platform specs)
daily_metric (date, app_id, platform, country, source, campaign_id?, ad_group_id?, metric jsonb/kolonlar)
content_post (channel, status, scheduled_at, published_url, metrics)
review (store, rating, text, reply_status)
release (app_id, version, released_at)
rule (trigger, condition, action, enabled)
action_request (actor, tool, payload, status: pending/approved/executed/failed, diff)
audit_log
api_key (hash, scopes, app_filter, expires_at)
```

---

## 8. Yol haritası

### Faz 0: İskelet (2–3 hafta)
- Monorepo, auth, workspace, App Hub, docker compose.
- Connector SDK + ilk konnektör: **RevenueCat** (en kolayı, webhook + REST).
- MCP server iskeleti + API key sistemi (erkenden, çünkü farklılaşma noktamız).

### Faz 1: "Tek ekranda ROAS" MVP (6–8 hafta)
- Okuma: **App Store Connect, Google Play, RevenueCat, Meta Ads, Google Ads, Apple Ads (Platform API)**.
- Unified metrics + blended ROAS/CAC dashboard.
- MCP: `query_metrics`, `get_app_overview`, `list_campaigns`, `explain_change`.
- **Lansman hikayesi:** "Claude'a sor: bu hafta hangi kampanyam para kaybettiriyor?"

### Faz 2: Aksiyon (6–8 hafta)
- Meta ve Google Ads yazma: kampanya taslağı, bütçe, durdurma. Approval queue + guardrail'ler.
- Content Studio: TikTok (draft mode), YouTube Shorts, Instagram Reels + Postiz köprüsü.
- Yorumlar + AI cevap taslağı.
- Kural motoru.

### Faz 3: Derinlik
- TikTok Ads, Apple Ads yazma, AppsFlyer/Adjust, PostHog/Amplitude/GA4.
- Remotion video şablonları ve varyasyon üretimi.
- MMP-lite SDK (SKAN + install referrer + deep link).
- **Orbitry Cloud** beta: Meta Full Access, Google Standard ve TikTok audit başvuruları bu fazdan önce başlamalı (paralel yürüsün).

### Faz 4: Ekosistem
- Konnektör marketplace'i, topluluk konnektörleri.
- Hazır "agent playbook"ları (Claude skill'leri): haftalık growth raporu, yeni ülke launch'ı, kreatif yorgunluk tespiti.

---

## 9. Lisans ve iş modeli

| Seçenek | Artı | Eksi |
|---|---|---|
| **AGPL-3.0 (çekirdek)** + MIT (`connector-sdk`, `sdk-js`, `mcp` client'ı) | Postiz modeli; rakiplerin kapalı SaaS fork'unu engeller; SDK'lar serbest kalır, entegrasyon kolay olur | Bazı kurumlar AGPL'den kaçınır |
| Apache-2.0 her şey | En yüksek benimseme | Büyük bir oyuncu alıp kapalı SaaS yapabilir |
| Open-core (EE klasörü) | Gelir modeli net | Topluluk güveni azalır |

**Öneri:** AGPL çekirdek + MIT SDK'lar. Gelir **Orbitry Cloud**'dan gelsin: hazır onaylı platform app'leri (kullanıcı Meta/TikTok review'u ile uğraşmasın; Cloud'un asıl değeri bu), barındırma, ekip özellikleri, yüksek kotalar.

---

## 10. Riskler

| Risk | Etki | Azaltma |
|---|---|---|
| Platform API değişiklikleri (Apple v5 kapanışı, Google token değişimi gibi) | Yüksek | Connector SDK izolasyonu, konnektör başına contract test, versiyon pinleme |
| TikTok publish audit'i | Yüksek | Draft mode ile başla, Cloud için erken başvur |
| Agent'ın yanlışlıkla para harcaması | Çok yüksek (güven) | Varsayılan approval, bütçe tavanı, dry-run, audit log |
| Store verisi gecikmeli ve tutarsız | Orta | "Veri tazeliği" göstergesi, kaynak bazlı güven etiketi |
| Kapsam çok geniş | Yüksek | Faz 1'i acımasızca dar tut: sadece **oku + ROAS + MCP** |
| Token güvenliği (self-host'ta) | Yüksek | Envelope encryption, secret rotation, en az yetkili scope |

---

## 11. İsim

Kriterler: kısa, telaffuzu kolay (TR ve EN), "app + büyüme/döngü" çağrışımı, npm'de boş, GitHub'da az çakışma.

Kontrol (2026-12-07): npm registry'de paket adı var mı ve domain'de site açılıyor mu. **Marka tescili ve domain WHOIS kontrolü yapılmadı.**

| İsim | npm | Domain (.com/.dev) | Fikir |
|---|---|---|---|
| **Orbitry** ⭐ | boş | site yok | Uygulaman yörüngede: launch → büyü → elde tut döngüsü. Özgün, aranabilir, ~8 GitHub repo çakışması. |
| **Apploop** | boş | site yok | Growth loop. Net ama jenerik, ~23 repo çakışması. |
| **Shipwave** | boş | shipwave.com dolu | "Ship" + dalga. .com dolu. |
| **Liftloop** | boş | site yok | Liftoff (büyük mobil reklam ağı) ile karışır, **önermiyorum**. |
| Mobstack | boş | — | Klasördeki "mob-studio" adına yakın ama daha az akılda kalıcı. |

**Önerim: `orbitry`.** GitHub org `orbitry` (veya `orbitry-hq`), npm scope `@orbitry/*`, domain `orbitry.dev`.
Tagline: *"The open-source growth OS for mobile apps. Agent-ready."*

---

## Kaynaklar
- Meta: [Ads Management Standard Access güncellemesi](https://developers.meta.com/blog/updates-to-ads-management-standard-access-feature/), [Marketing API Access](https://developers.facebook.com/docs/marketing-api/access/), [Authorization](https://developers.facebook.com/docs/marketing-api/get-started/authorization)
- Google Ads: [Access Levels](https://developers.google.com/google-ads/api/docs/api-policy/access-levels), [Developer Token](https://developers.google.com/google-ads/api/docs/first-call/dev-token)
- Apple Ads: [Use the Apple Ads Platform API](https://ads.apple.com/app-store/help/campaigns/0022-use-the-apple-ads-platform-api), [Campaign Management API 5](https://developer.apple.com/documentation/apple_ads/apple-search-ads-campaign-management-api-5)
- TikTok: [Developers FAQ](https://developers.tiktok.com/doc/getting-started-faq), [API for Business](https://ads.tiktok.com/help/article/marketing-api?lang=en), [Direct Post](https://developers.tiktok.com/doc/content-posting-api-reference-direct-post), [Content Sharing Guidelines](https://developers.tiktok.com/doc/content-sharing-guidelines)
- App Store Connect: [Analytics Reports API](https://developer-mdn.apple.com/help/app-store-connect-analytics/overview/analytics-reports-api)
- AppsFlyer: [Pull API aggregate](https://support.appsflyer.com/hc/en-us/articles/207034346), [Raw data pull](https://dev.appsflyer.com/hc/reference/raw_data_pull_api_tokenv2-overview)
- Pipeboard: [pipeboard.co](https://pipeboard.co/), [meta-ads-mcp](https://github.com/pipeboard-co/meta-ads-mcp), [Ads MCP](https://pipeboard.co/guides/ads-mcp)
- Postiz: [GitHub](https://github.com/gitroomhq/postiz-app)
- Hardal: [Shopify listing](https://apps.shopify.com/hardal)
- Rakip taramaları: [Superapp: AI marketing agents](https://superapp.dev/blog/best-ai-marketing-agents), [Appfigures alternatifleri](https://asoagency.io/compare/appfigures-alternatives), [Appvertiser 2026](https://www.appvertiser.ai/blog/mobile-app-marketing-2026-mid-year-state-of-the-industry)
