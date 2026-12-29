# Quy trình đo một màn

`UR` là lệnh CLI, `OUT` là thư mục báo cáo. Mỗi khung và trạng thái có thư mục con riêng, ví dụ `OUT/1440-default`.

## 1. So với design

Chỉ đo frame được giao:

```
UR check --frame <id|link> --url <url> --out OUT [--width <n>] [--root <sel>] [--step ...] [--state <tên>] [--attach <phiên>]
```

Lệnh này tải design mới nhất, đo trang hai lần độc lập, chỉ giữ điểm khác mà cả hai lần đều thấy, rồi lưu cách đo để lần sau chỉ cần `--frame`. Kết quả `unstable` nghĩa là hai lần khác nhau: tìm nguyên nhân (dữ liệu đổi, ảnh tải chậm, animation) rồi chạy lại, không báo là bug.

Frame xong khi: không còn `unstable`, không có cảnh báo, và mọi phần tử design đều đã ghép hoặc được xác nhận là thiếu thật bằng ảnh. Chưa đạt thì thêm `matches` và đo lại.

`design` và `capture` là bản đo một lần, dùng khi cần xem thử hoặc dò selector. Frame là cả trang thì chiều rộng tự lấy theo frame.

Nếu frame chỉ là một phần của trang (card, modal), thêm `--root "<selector>"` và `--width` là chiều rộng trang thật. Chọn lớp mang nền và bo góc của khối, thường là lớp ngoài cùng (với react-modal là `.ReactModal__Content`), không phải lớp nội dung bên trong.

Muốn đo trong Chrome người dùng đang mở: họ bật remote debugging, chạy `agent-browser --session <tên> --auto-connect tab new <url>`, rồi thêm `--attach <tên>`. Chỉ thao tác trong tab tự mở, xong thì đóng đúng tab đó. Không chạy `close` cho phiên này.

Nếu `actual.png` là trang đăng nhập dù đã đăng nhập, dừng lại và báo người gọi: phiên đã hết hạn, hoặc trang gốc `/` không trả về nội dung nên không nạp lại được phiên.

Đọc `warnings` và `notes` trước khi đọc lỗi. Chiều rộng lệch, trang bị chuyển hướng hoặc ghép được dưới khoảng 70% phần tử nghĩa là phép đo chưa dùng được: sửa nguyên nhân rồi đo lại, đừng báo lỗi hàng loạt từ đó.

## 2. Đưa trang về đúng trạng thái của frame

| Trạng thái | Cách tạo |
|---|---|
| Hover, focus | `--step "hover <sel>"`, `--step "focus <sel>"` |
| Active | `--step "hover <sel>" --step "mouse down"` |
| Modal, dropdown | `--step "click <sel>" --step "wait <sel>"` |
| Disabled | Tìm phần tử disabled có sẵn, hoặc để trống trường bắt buộc |
| Loading, lỗi, rỗng | `--mock file.json` với `[{"match":"/api/orders","mode":"loading"}]`, mode `loading`, `error`, `empty` hoặc `body` |
| Text dài | `--stretch "<sel>"` |
| Nhiều phần tử | mode `body` với mảng dài, đúng cấu trúc API thật |

- Đặt tên bằng `--state`, mỗi trạng thái một thư mục `--out` riêng. Nếu được yêu cầu xem trạng thái không có frame thì dùng `capture`, chỉ kiểm tra vỡ layout.
- Tìm đường dẫn API trong code. Kiểm tra API rỗng trả về `[]` hay `{ "items": [] }`, rồi dùng `body` cho đúng cấu trúc.
- `--mock` chỉ chặn request từ trình duyệt. Có cảnh báo không khớp mock, hoặc dữ liệu lấy ở server, thì ghi trạng thái đó vào `notTested`.
- Không bấm nút gây thay đổi dữ liệu thật (gửi, xoá, thanh toán).

## 3. Đánh giá từng kết quả

Mở `design.png`, `actual.png` và `diff.png`. `diff.png` chỉ để định hướng, vì hai bên render chữ khác nhau. Với mỗi kết quả trong `compare.json`:

- **Tìm nguyên nhân trong code**, ghi file và dòng. Một nguyên nhân gây nhiều sai lệch thì giữ một mã chính, ghi chú các mã còn lại.
- **`via: position` hoặc `geometry`** là ghép suy đoán, phải xác nhận bằng ảnh.
- **Thiếu phần tử:** tìm trên ảnh trước. Nếu có thật mà ghép trượt, thêm selector vào kết quả trả về để lưu vào `matches`, và đo riêng phần tử đó.
- **`confirm`:** mở component và xem các variant. Nếu có variant đúng với design mà code chọn sai, đổi thành `bug`. Nếu trang ghi đè style của component, cũng là `bug`. Còn lại giữ `confirm` kèm 2-3 hướng xử lý.
- **`content`:** dữ liệu mẫu thì giữ nguyên. Nhãn, tiêu đề hoặc nút sai chữ thì đổi thành `bug`.
- **Số đo từ design được làm tròn tới 1px**, nên lệch 1-2px ở khung lồng nhau cần kiểm lại trong Figma.
- **Letter-spacing ghi hai giá trị** là khi Figma không cho biết px hay %. Mở Figma xem đơn vị trước khi kết luận.
- Nhìn ảnh để tìm thứ số đo không bắt được: gradient, sai ảnh, sai icon, thứ tự lớp, phần tử thừa trong `extras`.

Ghi `OUT/verdicts.json`:

```json
{
  "summary": "Một hai câu kết luận.",
  "findings": {
    "a1b2c3d4": { "category": "bug", "file": "src/pages/Orders.tsx", "line": 21, "note": "Nguyên nhân" },
    "e5f6a7b8": { "category": "confirm", "note": "...", "options": ["Giữ component", "Thêm size md"] },
    "0f1e2d3c": { "category": "false-positive", "note": "Lý do cụ thể" }
  },
  "extra": [{ "title": "Icon", "property": "Sai icon", "design": "...", "actual": "...", "severity": "medium", "file": "...", "line": 1, "frame": "12:34" }],
  "notTested": ["Trạng thái lỗi: dữ liệu lấy ở server"]
}
```

`category`: `bug`, `confirm`, `content`, `false-positive`. Loại một kết quả phải có lý do kiểm chứng được. Không chắc thì giữ lại và nói rõ là chưa chắc.

## 4. Xuất báo cáo

Chạy `UR report --dir OUT --title "<màn>"`.

## 5. Kiểm tra thêm (chỉ khi được yêu cầu)

```
UR widths --url <url> --out OUT --screen <màn> [--root, --step, --state, --attach như capture]
```

Lệnh này đo hết các bề rộng trong `layout` của cấu hình, chỉ chạy khi người dùng yêu cầu. Cần khai báo trước bằng `init --mode ...`: tìm bề rộng cột và breakpoint trong style, rồi hỏi dự án là `webview` (một cột kiểu điện thoại, trên desktop nằm giữa nền trống) hay `responsive`. Không có design thì không đoán design nên trông thế nào.

| Kiểu | Kiểm tra gì |
|---|---|
| `webview`, nhỏ nhất và lớn nhất | Vỡ layout; khối vừa khít ở bản nhỏ nhưng không giãn theo ở bản lớn |
| `webview`, desktop | Cột nội dung đúng bề rộng và nằm giữa; chữ, ảnh, nút, header, popup không lọt ra ngoài cột; kích thước giống bản lớn nhất |
| `responsive` | Chỉ vỡ layout, vì layout được phép đổi theo bề rộng |

- Phần cố ý nằm ngoài cột (ví dụ khung mã QR cạnh cột) thì hỏi người dùng rồi thêm selector vào `layout.ignoreOutside`.
- Kích thước khác nhau giữa bản lớn nhất và desktop luôn là `confirm`. Tìm luật CSS gây ra, thường là media query, và ghi file cùng dòng vào `verdicts.json`.
- Có `failed` thì bề rộng đó chưa được kiểm tra, báo cáo sẽ ghi như vậy.
