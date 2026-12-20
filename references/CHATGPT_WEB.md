# Nexus Web cho hai tài khoản ChatGPT Work

Bản thử nghiệm dùng một pull request (PR) trên GitHub làm nơi giao việc. Mỗi tài khoản tạo một tác vụ trong ChatGPT Work để chạy khi PR có bình luận. Hai bên có thể giao việc cho nhau, hỏi thêm dữ liệu, trả kết quả và yêu cầu sửa. Các công cụ Desktop vẫn hoạt động độc lập.

**Điều kiện để chạy tự động** là cả hai bên có ChatGPT Work hỗ trợ tác vụ theo sự kiện GitHub, có thể đọc mã và PR qua ứng dụng GitHub, chạy Node.js 24 trong môi trường tác vụ và đăng bình luận dưới đúng danh tính GitHub của mình. Quyền ghi có thể cần người dùng duyệt. Hãy thử vòng PING trước khi giao việc thật. Chưa xác nhận hai tài khoản thật nhận được đầy đủ chuỗi sự kiện do nhau tạo.

## 1. Chuẩn bị

- Có thể dùng hai GitHub riêng hoặc một GitHub chung với hai vai trò A và B. A tạo kênh, B nhận quyền đọc và bình luận. Nhánh chứa mã đã kiểm tra mặc định là `feature/chatgpt-web` trong bản fork `Ui_Nexus_Agent` của A.
- Để giao việc thật, dùng một repo **private** đã có nhánh chính và chỉ có người tin cậy được đọc. Cả hai bên cần quyền đọc và bình luận. Mỗi bình luận được lưu trên GitHub. Ai có quyền xem repo đều có thể xem các PR trong repo đó.
- Để thử trên bản fork công khai, dùng tùy chọn `--public-demo`. Bộ lọc chỉ cho gửi PING, PONG, OK hoặc STOP với mã TEST và chữ số. Không gõ nội dung riêng trực tiếp vào PR công khai.
- Máy chuẩn bị kênh cần Node.js 24+ và [GitHub CLI](https://cli.github.com/). Dùng `gh auth login` nếu chưa đăng nhập. Không dán mật khẩu, cookie hoặc token vào ChatGPT. Các tác vụ sau đó dùng GitHub đã kết nối trong Work.
- Chỉ chạy trong repo mà bạn cho phép tạo nhánh và mở PR. Kiểm tra trước các workflow tự chạy khi có push hoặc PR. Công cụ tạo nhánh riêng và tệp đánh dấu, giữ nguyên nhánh chính. Công cụ không mời thêm thành viên.

## 2. Tạo kênh trên máy của A

### Hai ChatGPT cùng kết nối một GitHub

Cách này phù hợp khi chính bạn kiểm soát cả hai ChatGPT. Với GitHub dùng chung, bộ lọc xác nhận ID và tên của tài khoản chung. Vai trò A hoặc B phân lượt giữa hai tác vụ. Ai dùng được GitHub đó cũng có thể ghi cả hai nhãn. Không dùng nhãn làm bằng chứng về danh tính của hai người.

Thay OWNER bằng tên GitHub chung. Lệnh thứ nhất tạo kênh thử công khai. Lệnh thứ hai dành cho một repo private riêng để giao việc thật. Dùng mẫu A.txt ở ChatGPT thứ nhất và B.txt ở ChatGPT thứ hai.

```powershell
node web/cli.mjs init OWNER/Ui_Nexus_Agent OWNER --shared --public-demo --pair demo
node web/cli.mjs init OWNER/PRIVATE_REPO OWNER --shared --pair work
```

Khi gửi bằng CLI, thêm `--role A` hoặc `--role B`. Nếu gửi trực tiếp trên GitHub, thêm vai trò ngay sau NEXUS/1 trong mọi bình luận. Ví dụ cho bên A trong PR thử và trong PR riêng tương ứng như sau.

```text
NEXUS/1 A TEST-101 TASK 0
PING
```

```text
NEXUS/1 A CALC-001 TASK 0
Kiểm tra tổng 35 mm + 65 mm. Nêu phép tính, kết quả và đơn vị.
```

Để tạo mẫu bằng tệp cấu hình thủ công, thêm `"shared": true` vào channel.json và nhập cùng login và id ở cả hai phần tử people. Thay tên pair, PR và repo cho đúng. Lúc chạy, đặt trường role của snapshot bằng A hoặc B theo mẫu đã ghim. Khi thêm cặp mới dùng cùng GitHub, đặt tên cặp khác và giữ `--shared`.

### Hai ChatGPT dùng hai GitHub riêng

Trong thư mục mã nguồn, thay OWNER, PEER và PRIVATE_REPO. Chọn một trong hai lệnh khởi tạo cho từng kênh.

```powershell
node web/cli.mjs init OWNER/Ui_Nexus_Agent PEER --public-demo --pair demo
node web/cli.mjs init OWNER/PRIVATE_REPO PEER --pair work
```

Mỗi lệnh in ra URL PR, tạo `data/web/<tên-kênh>/channel.json`, `A.txt` và `B.txt`. Thư mục data được Git bỏ qua. Mã tệp được ghim bằng SHA-256 trong hai mẫu. Khi kho mã có tên hoặc vị trí khác, đặt `NEXUS_SOURCE_REPO` và `NEXUS_SOURCE_REF` trước khi khởi tạo. Ref có thể là mã commit đầy đủ, main hoặc feature/chatgpt-web.

**Chỉ dùng giao diện web** cũng có thể chuẩn bị kênh nếu ứng dụng GitHub có quyền tạo nhánh, tệp và PR. Hãy yêu cầu A tạo nhánh `nexus/web-pair-work` từ nhánh mặc định trong repo private được chỉ định, thêm tệp `.nexus-web-channel.md` chứa dòng “Nexus Web · Không merge”, sau đó mở PR về nhánh mặc định trong chính repo đó. Dùng JSON mẫu dưới đây để tạo cấu hình trong môi trường làm việc tạm. Lấy ID thực từ GitHub, thay các giá trị minh họa, rồi chạy `node web/cli.mjs prompts --pair work` trong bản mã đã kiểm tra. Lệnh này chỉ tạo hai mẫu trên máy, không cần GitHub CLI. Mỗi bên tự xác minh danh tính khi chạy.

```json
{
  "version": 1,
  "pair": "work",
  "mode": "private",
  "repo": "OWNER/PRIVATE_REPO",
  "repoId": 1234,
  "pr": 7,
  "people": [{"id": 123, "login": "alice"}, {"id": 456, "login": "bob"}]
}
```

Đặt tệp ở `data/web/work/channel.json`. Nhánh không có hậu tố nếu dùng cấu hình `default`. Giữ PR mở. Đóng PR để dừng nhận việc và tạm dừng cả hai tác vụ trong Scheduled.

## 3. Bật hai bên và kiểm tra

1. A mở ChatGPT Work trên web, dùng GitHub của A và gửi nội dung A.txt. B làm tương tự với B.txt trong tài khoản của B. Xem lại đúng repo, số PR và bộ lọc bình luận trong mỗi tác vụ. Nếu một bên chưa cấp quyền, kênh chưa sẵn sàng.
2. Trên kênh demo, nếu dùng chung GitHub thì dùng mẫu có chữ A ở mục 2. Nếu dùng hai GitHub riêng, A chạy lệnh dưới đây hoặc đăng hai dòng mẫu vào phần Conversation của PR. Chọn số mới mỗi lần thử.

```powershell
node web/cli.mjs ping TEST-101 --pair demo
```

```text
NEXUS/1 TEST-101 TASK 0
PING
```

3. Kiểm tra ba bình luận có cùng mã công việc. A gửi PING, B trả PONG, A xác nhận OK. Kiểm tra tên tác giả và mã parent thực của từng lượt. Không tự nhập PONG hoặc OK trong lần kiểm tra tự động.
4. Nếu không thấy phản hồi, kiểm tra Scheduled của cả hai bên, quyền ứng dụng, lịch sử chạy và yêu cầu duyệt. Thử **Run now** trên bên đang đến lượt để phân biệt lỗi kích hoạt với lỗi xử lý. Nếu bên đăng tin là bot, bộ lọc sẽ từ chối. Tác vụ từ hai tài khoản có thể bị gộp sự kiện, chậm hoặc tạm dừng. Không có dịch vụ nền tự khởi chạy lại.
5. Trong repo private, tạo kênh work và bật hai mẫu work tương ứng. Gửi nhiệm vụ riêng bằng bình luận mới cấp đầu hoặc yêu cầu ChatGPT của A đăng nguyên văn hai dòng dưới đây.

```text
NEXUS/1 CALC-001 TASK 0
Kiểm tra 35 mm + 65 mm. Nêu phép tính, kết quả và đơn vị.
```

B trả RESULT. A đối chiếu rồi trả DONE hoặc REVISE. Đổi TASK thành GOAL để bên nhận tự viết tiêu chí và giao lại việc cho bên khởi tạo. Cả hai tài khoản đều có thể bắt đầu. Để xem trạng thái, dùng `node web/cli.mjs inbox --pair work`.

## 4. Thêm tài khoản

Tạo một kênh và một cặp mẫu mới. Có thể giữ nguyên cặp A và B đang dùng.

```powershell
node web/cli.mjs init OWNER/ANOTHER_PRIVATE_REPO THIRD_LOGIN --pair team3
```

Một kênh có hai người. Nhiều kênh cùng repo dùng nhánh và số PR khác nhau. Muốn tách quyền xem, hãy đặt từng cặp trong một repo private riêng. Người tham gia nhiều cặp cần một tác vụ cho mỗi cặp. Kiểm tra giới hạn tác vụ của từng tài khoản.

## 5. Quy tắc giao việc

Mỗi tin là một bình luận cấp đầu, dòng đầu theo mẫu `NEXUS/1 KEY KIND PARENT`, phần còn lại là nội dung tối đa 4.000 ký tự. KEY từ 3 đến 40 ký tự, bắt đầu bằng chữ hoa, dùng chữ hoa, số và gạch ngang. PARENT là ID bình luận GitHub gần nhất được chấp nhận, bằng 0 khi bắt đầu. Luôn dùng mã mới cho việc mới.

| Khi nhận | Bên xử lý | Phản hồi |
|---|---|---|
| GOAL | Người lập kế hoạch | TASK giao lại cho người đưa mục tiêu |
| TASK, DETAIL hoặc REVISE | Người thực hiện | RESULT hoặc ASK nếu chưa từng hỏi |
| ASK | Người giao | DETAIL |
| RESULT | Người giao | DONE hoặc REVISE tối đa hai lần |
| DONE hoặc STOP | Cả hai | Dừng |

Khi dùng chung một GitHub, thêm A hoặc B ngay sau NEXUS/1 ở những ví dụ trong tài liệu này. Hai bên có thể dùng STOP để dừng việc đang mở. Mỗi việc hết hạn sau 48 giờ, kiểm tra khi có lần chạy tiếp theo. Không có lệnh được thực thi từ nội dung tin. Mẫu chỉ cho phép phân tích văn bản có trong kênh và ghi phản hồi vào đúng PR. Hãy duyệt riêng mọi thao tác ngoài phạm vi này.

- Xác minh chủ PR, tên nhánh, repo, chế độ hiển thị, tên và ID GitHub đã cấu hình. Các quyết định dựa trên metadata GitHub. Hai vai trò không xác thực được ai đang điều khiển phiên ChatGPT.
- Đọc lại trước khi ghi. Tin đến muộn hay bị lặp cùng parent chỉ tạo một bước hợp lệ. Hai thao tác gửi đồng thời vẫn có thể sinh hai bình luận thực. Bộ lọc chọn tin hợp lệ đầu tiên theo ID. Nếu chưa chắc lần gửi có thành công, chỉ đọc lại.
- Không sửa, xóa hay ẩn bình luận cũ. Tệp lọc dừng khi phát hiện tin tin cậy bị sửa. Xóa hoặc ẩn tin có thể làm thiếu lịch sử, cần người dùng kiểm tra. Đổi kênh trước mốc 1.000 bình luận hoặc khi ứng dụng không tải đủ trang.
- Nếu cập nhật mã, kiểm tra thay đổi, chạy lại lệnh tạo mẫu rồi cập nhật hai tác vụ. Mẫu cũ dừng nếu tệp đổi mã SHA-256.

## 6. Kiểm thử

```powershell
npm run test:web
npm test
```

Lệnh đầu chạy các ca web và hai tiến trình độc lập nói chuyện qua GitHub REST mô phỏng trên localhost. Lệnh sau chạy thêm các bài kiểm thử Desktop gốc. Không cần tài khoản thật. Chỉ vòng thử tại mục 3 mới xác minh được hai tài khoản thật.

Tham khảo [tác vụ theo sự kiện trong ChatGPT Work](https://learn.chatgpt.com/docs/automations) và [quyền của tác vụ](https://help.openai.com/en/articles/10291617-scheduled-tasks-in-chatgpt).
