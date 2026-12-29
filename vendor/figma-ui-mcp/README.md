# figma-ui-mcp (bản gắn kèm)

Lấy từ [figma-ui-mcp](https://github.com/TranHoaiHung/figma-ui-mcp) 2.5.30 của TranHoaiHung, giấy phép MIT (xem `LICENSE`).

Chỉ gắn phần cầu nối (`server/bridge-server.js`) và plugin Figma (`plugin/`). Đã đổi so với bản gốc:

- Chỉ cho 4 lệnh đọc trong `server/allowed-ops.js`. Mọi lệnh sửa Figma và xuất asset bị từ chối.
- Từ chối request từ trang web. Lệnh `/exec` chỉ nhận từ dòng lệnh trên máy.
- Chỉ nghe ở 127.0.0.1, không đổi được bằng biến môi trường.
- Không tự dừng tiến trình khác đang giữ cổng, không nhảy sang cổng khác.
- Bỏ `/clear`, thêm `/shutdown`.
- `plugin/ui.html`: đổi 3 dòng thông báo chờ kết nối. `plugin/code.js` giữ nguyên, nên vẫn có mã sửa Figma, nhưng cầu nối này không gửi lệnh nào tới phần đó.

Khi nâng phiên bản: chép lại các file từ gói npm rồi áp dụng lại những thay đổi trên.
