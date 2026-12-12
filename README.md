# ⚔️ Bot Bang Chiến — bản Vercel (miễn phí, chạy 24/7, không cần bật máy)

Bot Discord điểm danh bang chiến + trang web xếp đội, chạy trên **Vercel** (miễn phí) với database **Neon** (miễn phí). Không cần thẻ ngân hàng, không cần máy chủ.

**Cách hoạt động:** mỗi khi có người gõ lệnh hay bấm nút trong Discord, Discord gửi yêu cầu tới trang `https://<tên-bạn>.vercel.app/api/interactions`. Vercel chạy code xử lý rồi trả lời trong tích tắc, nên không cần máy nào bật 24/7.

**Luồng sử dụng**

1. Admin gõ `/diemdanh mo tieude:Bang chiến 20h thoigian:60` → bot đăng tin nhắn có nút **✅ Điểm danh**.
2. Thành viên bấm **Điểm danh** (hoặc **Báo bận** nếu không đi được). Lần đầu sẽ hiện form hỏi **nickname**, **môn phái** và **vai trò mong muốn**, lần sau bấm là xong. Tên hiện ngay trong danh sách trên tin nhắn.
3. Admin mở trang web, xem danh sách (tự làm mới vài giây/lần) và xếp vào **Đoàn 1 / Đoàn 2** (mỗi đoàn 5 team × 6 ô): bấm **📥 Lấy đội hình đợt trước** để chép đội hình tuần trước, rồi kéo thả chỉnh lại hoặc bấm **🎲 Xếp tự động** cho người mới. Mỗi team chọn được **Làn** và **Vai trò đội**; mỗi người có ô ghi chú **Kỹ năng/Skill**. Người chưa vào team nằm ở cột **Dự bị**, người báo bận hiện riêng bên dưới.
   Tab **Đội hình chính thức** là đội hình cố định của bang, xếp từ toàn bộ thành viên đã đăng ký; mỗi trận vào tab Xếp đội bấm **📥 Lấy đội hình…** → **⭐ Đội hình chính thức** (ai đã điểm danh vào đúng chỗ, ai bận/chưa điểm danh để trống, bấm lại để thêm người điểm danh muộn). Tab **Thành viên** có bảng tổng hợp số người theo từng phái và vai trò mong muốn (bấm thẻ phái để lọc).
4. Bấm **Gửi lên Discord** để bot đăng **ảnh** bảng xếp đội, có thể tag từng người. Nút **🖼️ Tải ảnh** để lưu ảnh về máy.
5. Tab **🗺️ Sa bàn**: bản đồ bang chiến dựng thành bàn cát 3D (tháp 2 phe, nhà chính, tên địa điểm) để bày chiến thuật:
   - Chọn **Phe ta** (Xanh/Đỏ) và nguồn team (**Đội hình chính thức** hoặc một đợt điểm danh). Kéo team ở cột trái thả vào bản đồ (hoặc bấm team rồi chạm bản đồ) để cắm cờ của team đó; cờ hiện tên team và số người, bấm vào cờ để xem danh sách thành viên.
   - **＋ Cờ xanh / ＋ Cờ đỏ** để cắm cờ tự do (VD vị trí địch), đặt tên tùy ý. **➜ Mũi tên** để vẽ hướng đi.
   - Kéo cờ để di chuyển · chuột trái xoay bàn, chuột phải kéo, lăn chuột zoom · **🎥 3D / ⬇️ Từ trên** đổi góc nhìn · Delete xóa cờ đang chọn · **Ctrl+Z** hoàn tác, **Ctrl+Y** làm lại (hoặc nút ↶ ↷).
   - Lưu tự động; tạo nhiều **phương án** (＋ Mới, ⧉ Nhân bản). **🖼️ Tải ảnh** lưu ảnh sa bàn; **Gửi lên Discord** gửi ảnh vào kênh của đợt điểm danh đang chọn làm nguồn.
   - Đổi bản đồ: thay file `public/sa-ban.jpg`; vị trí tháp nằm ở đầu file `public/sa-ban.js` (tính theo pixel trên ảnh 950×531).

---

## Cài đặt (khoảng 20–30 phút, làm một lần)

### A. Tạo bot trên Discord

1. Vào https://discord.com/developers/applications → **New Application** → đặt tên (VD: Bang Chiến) → Create.
2. Trang **General Information**: copy và lưu lại **APPLICATION ID** và **PUBLIC KEY**.
3. Trang **Bot** → **Reset Token** → copy **token** (chỉ hiện 1 lần, giữ bí mật).
4. Trang **OAuth2 → URL Generator**:
   - Scopes: tick `bot` và `applications.commands`
   - Bot Permissions: tick `View Channels`, `Send Messages`, `Embed Links`, `Read Message History`
   - Copy link ở cuối trang → mở trên trình duyệt → chọn server của bang → Authorize.
5. Lấy **Server ID**: Discord → User Settings → Advanced → bật **Developer Mode** → chuột phải vào tên server → **Copy Server ID**.

### B. Đưa code lên GitHub

1. Tạo tài khoản ở https://github.com (nếu chưa có).
2. Bấm **+** (góc trên phải) → **New repository** → tên `bot-bang-chien` → chọn **Private** → **Create repository**.
3. Ở trang repo mới, bấm link **uploading an existing file**.
4. Giải nén file zip, mở thư mục `bang-chien-vercel`, **chọn tất cả file và thư mục bên trong** (`api`, `lib`, `public`, `dev`, `config.js`, `package.json`, `package-lock.json`, `vercel.json`, `README.md`) rồi kéo thả vào trang GitHub → **Commit changes**.
   > Không kéo thư mục `node_modules` nếu có.

### C. Deploy lên Vercel

1. Vào https://vercel.com → **Sign Up** → chọn **Hobby** → **Continue with GitHub**.
2. **Add New… → Project** → chọn repo `bot-bang-chien` → **Import**.
3. *Framework Preset*: để **Other**. Mở mục **Environment Variables** và thêm từng dòng:

   | Key | Value |
   |---|---|
   | `DISCORD_TOKEN` | token ở bước A3 |
   | `DISCORD_APPLICATION_ID` | Application ID ở bước A2 |
   | `DISCORD_PUBLIC_KEY` | Public Key ở bước A2 |
   | `GUILD_ID` | Server ID ở bước A5 |
   | `ADMIN_PASSWORD` | mật khẩu vào trang web (tự đặt) |

4. Bấm **Deploy**, đợi khoảng 1 phút.

### D. Tạo database (Neon, miễn phí)

1. Vào trang project trên Vercel → tab **Storage** → **Create Database** → chọn **Neon** (Serverless Postgres) → **Continue**.
2. Region: chọn **US East (Washington, D.C.) — iad1** (cùng chỗ với Vercel cho nhanh). Plan: **Free**. → **Create**.
3. Màn hình *Connect Project*: chọn project `bot-bang-chien`, tick đủ Development / Preview / Production → **Connect**. (Vercel tự thêm biến `DATABASE_URL`.)
4. Sang tab **Deployments** → bấm **⋯** ở bản deploy mới nhất → **Redeploy** → Redeploy. *(Phải redeploy thì biến mới có hiệu lực.)*

### E. Kết nối với Discord

1. Ở trang project trên Vercel, mục **Domains** có địa chỉ dạng `bot-bang-chien-xxx.vercel.app`. Mở địa chỉ đó (dùng đúng địa chỉ này, không dùng link dài có mã ngẫu nhiên).
2. Đăng nhập bằng `ADMIN_PASSWORD` → bảng **⚙️ Cài đặt** tự mở ra.
3. Bấm **🚀 Tạo database & đăng ký lệnh Discord**. Các dòng chuyển thành ✅ là được.
4. Bấm **Copy** ở dòng *Interactions Endpoint URL* → quay lại Discord Developer Portal → **General Information** → dán vào ô **Interactions Endpoint URL** → **Save Changes**.
   Discord sẽ thử gọi tới trang của bạn; lưu thành công nghĩa là đã thông.
5. Vào kênh Discord của bang, gõ `/diemdanh mo tieude:Test` để thử. 🎉

---

## Lệnh trong Discord

| Lệnh | Ai dùng | Tác dụng |
|---|---|---|
| `/dangky` | Mọi người | Mở form đăng ký / sửa nickname + môn phái (hoặc điền luôn `nickname:` `monphai:`) |
| `/hoso` | Mọi người | Xem thông tin mình đã đăng ký |
| `/diemdanh mo tieude:… [thoigian:phút]` | Admin | Mở đợt điểm danh trong kênh hiện tại; có `thoigian` thì tự đóng |
| `/diemdanh dong` | Admin | Đóng đợt đang mở gần nhất |
| `/diemdanh web` | Admin | Lấy link trang xếp đội |
| `/dongbo` | Admin | Đồng bộ danh sách thành viên với kênh `💬﹕chat⋅saber`: xóa ai đã rời server / không còn xem được kênh, khôi phục ai từng bị xóa nhưng vẫn ở kênh. Bấm xác nhận mới áp dụng |

**Đồng bộ thành viên** (`/dongbo` trong Discord, hoặc nút **🔄 Đồng bộ Discord** ở tab Thành viên trên web):
- Bot kiểm tra từng người đã đăng ký: **đã rời server** hoặc **không xem được kênh chat của bang** (tức là không tag được họ ở kênh đó) thì đưa vào danh sách xóa. Luôn hiện danh sách để xem trước — chỉ áp dụng khi bấm xác nhận; trên web có thể bỏ tích từng người.
- Kênh mặc định là `💬﹕chat⋅saber`, tìm theo phần chữ và số của tên nên emoji hay dấu trang trí không ảnh hưởng (sửa `syncChannelName` trong `config.js`). Muốn chắc chắn thì đặt biến **`SYNC_CHANNEL_ID`** = ID kênh (chuột phải kênh → Copy Channel ID). Bot phải có quyền xem kênh này.
- Nên bật **Server Members Intent** (Developer Portal → Bot → Privileged Gateway Intents) để kiểm tra nhanh. Không bật vẫn chạy được, chỉ chậm hơn vì bot hỏi từng người.
- Nếu kết quả định xóa từ 90% danh sách trở lên, bot tự dừng (thường do nhầm kênh / thiếu quyền) và không xóa ai.
- **Xóa không mất hồ sơ:** xóa thành viên (trên web hoặc khi đồng bộ) chỉ ẩn họ khỏi danh sách và gỡ khỏi các đợt điểm danh; nickname, môn phái, vai trò vẫn được giữ. Lần đồng bộ sau, ai **đã bị xóa mà vẫn xem được kênh** sẽ được đề xuất **khôi phục** với thông tin cũ. Vì vậy xóa tay một người vẫn còn trong kênh thì lần đồng bộ sau họ sẽ quay lại (bỏ tích nếu không muốn).
- Người bị xóa cũng có thể tự đăng ký lại bằng `/dangky` hoặc nút Điểm danh.

Nút trên tin nhắn: **✅ Điểm danh**, **🙅 Báo bận**, **✏️ Sửa thông tin**. Không có nút Đóng trên tin nhắn — admin đóng bằng `/diemdanh dong` hoặc trên web.

**Ai là admin?**
- Nên đặt biến **`ADMIN_ROLE_ID`** trên Vercel (ID của role Bang chủ/Phó bang; bật Developer Mode → Server Settings → Roles → chuột phải role → Copy Role ID) rồi Redeploy. Khi đó **chỉ người có role này** dùng được `/diemdanh`, kể cả khi server cấp quyền rộng cho mọi người.
- Không đặt thì mặc định là người có quyền *Administrator* hoặc *Manage Server*.
- **Chỉ cho một role điểm danh** (VD role *Hyper Saber*): thêm biến **`MEMBER_ROLE_ID`** = ID của role đó rồi Redeploy. Người không có role bấm Điểm danh / Báo bận / `/dangky` sẽ bị từ chối (admin vẫn dùng được). Nhiều role thì cách nhau dấu phẩy.
- Muốn lệnh `/diemdanh` chỉ hiện với role admin: *Server Settings → Integrations → chọn bot → /diemdanh → thêm role, bỏ @everyone*.

## Sửa đổi sau này

- **Sửa code / môn phái:** mở file trên GitHub (VD `config.js`) → bấm ✏️ → sửa → **Commit changes**. Vercel tự deploy lại sau khoảng 1 phút.
- **Đổi số đoàn / số team / số người mỗi team, danh sách Làn, Vai trò đội và Vai trò mong muốn:** sửa phần `groups`, `teamSize`, `lanes`, `teamRoles`, `playerRoles` trong `config.js`. Sửa `playerRoles` xong nhớ vào ⚙️ Cài đặt → **Đăng ký lại lệnh Discord**. Áp dụng cho các đợt điểm danh mở sau đó.
- **Đổi danh sách môn phái:** sửa `config.js` như trên, đợi deploy xong rồi vào web → ⚙️ Cài đặt → **Đăng ký lại lệnh Discord** để lệnh `/dangky` cập nhật. Không đổi `id` của phái đã có người đăng ký.
- **Đổi mật khẩu / biến:** Vercel → Settings → Environment Variables → sửa → Redeploy.

## Lưu ý

- Gói miễn phí của Neon sẽ "ngủ" khi lâu không dùng. Lần bấm đầu tiên sau thời gian dài có thể chậm hơn 1–2 giây; nếu Discord báo *"Tương tác này không thành công"* thì bấm lại là được.
- Trang web tự làm mới mỗi 4 giây (không phải tức thì như bản chạy máy riêng).
- Đợt có hẹn giờ tự đóng sẽ được đóng ngay khi có người bấm nút hoặc mở trang web sau thời điểm đó.
- Gói Hobby của Vercel chỉ dành cho mục đích cá nhân, phi thương mại — bot cho bang là hợp lệ.
- Gói Hobby cho tối đa **12 file trong thư mục `api/`** (mỗi file là một hàm). Hiện đang dùng 11, thêm tính năng mới nên gộp vào file có sẵn.

## Cập nhật lên bản mới

Khi nhận bản code mới: vào repo trên GitHub → **Add file → Upload files** → kéo thả toàn bộ file/thư mục của bản mới vào (file trùng tên sẽ được thay) → **Commit changes**. Vercel tự deploy lại sau khoảng 1 phút. Dữ liệu trong database giữ nguyên.
> Nếu bạn đã tự sửa `config.js` trên GitHub thì đừng kéo đè file đó (hoặc sửa lại sau khi kéo).

## Chạy thử trên máy (không bắt buộc)

```bash
npm install
npm run dev
```
Mở http://localhost:3000, mật khẩu `demo`. Không có `DATABASE_URL` thì dùng database tạm kèm dữ liệu mẫu, cứ vài giây có thêm người "điểm danh".

## Cấu trúc thư mục

```
config.js            danh sách môn phái, số đội mặc định
api/interactions.js  nơi Discord gửi lệnh/nút/form tới
api/*.js             API cho trang web (đăng nhập, đợt điểm danh, xếp đội, cài đặt)
lib/bot.js           xử lý lệnh, nút, form
lib/discord.js       gọi Discord, dựng tin nhắn, kiểm tra chữ ký
lib/store.js         đọc/ghi database
lib/teams.js         cấu trúc Đoàn → Team → ô
lib/sync.js          đồng bộ thành viên với Discord (/dongbo)
lib/db.js            kết nối Neon Postgres
public/              giao diện web
public/sa-ban.js     sa bàn 3D (tải khi mở tab Sa bàn); bản đồ: public/sa-ban.jpg
public/vendor/       thư viện three.js (vẽ 3D, giấy phép MIT)
dev/server.js        chạy thử trên máy
```
