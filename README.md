# Thi trực tiếp · Trung tâm Bách Trí

Phần mềm thi chung kiểu Kahoot do cô Oanh dùng cho lớp: cô tạo phòng, học sinh vào bằng mã 6 số trên điện thoại, trả lời trực tiếp, xem lời giải ngay sau mỗi câu.

Địa chỉ: https://thi.bachtri.net (học sinh), https://thi.bachtri.net/host.html (cô).

## Khác Kahoot ở chỗ nào
- Câu hỏi dài, có đoạn văn đọc hiểu cuộn được, có ảnh, có công thức toán `$\frac{a}{b}$` (KaTeX). Câu hỏi hiện cả trên điện thoại học sinh.
- Tối đa 200 câu mỗi bộ đề, tối đa 150 em mỗi phòng.
- Ba kiểu câu: một đáp án (2–6 lựa chọn), nhiều đáp án, điền đáp án (nhận 1/2 = 0,5 = 0.5).
- Sau mỗi câu: đáp án đúng, thống kê cả lớp, lời giải chi tiết. Cuối buổi học sinh xem lại toàn bộ bài làm kèm lời giải.
- Thi theo tổ, đảo thứ tự đáp án theo từng em, điểm x2 hoặc không tính điểm cho từng câu, thời gian riêng từng câu.
- Cô tải kết quả CSV (mở bằng Excel) và xem danh sách câu nên giảng lại.
- Đáp án đúng chỉ nằm ở máy chủ, chỉ gửi cho học sinh sau khi hết giờ từng câu.

## Cấu trúc
- `docs/`: giao diện (GitHub Pages). `index.html` cho học sinh, `host.html` cho cô, `quizfmt.js` đọc đề dạng văn bản.
- `worker/`: máy chủ phòng thi (Cloudflare Worker + Durable Object, gói miễn phí).
- `test/`: kiểm thử (`node e2e.mjs`, `node parser.test.mjs`).

## Định dạng bộ đề
Xem nút "Đề mẫu" và "Chép lệnh cho AI" ở trang của cô.

## Chạy thử trên máy
```
cd worker && npm install && npx wrangler dev --port 8787
cd docs && python3 -m http.server 8080
# mở http://localhost:8080/host.html?api=http://localhost:8787
```

## Giới hạn gói miễn phí Cloudflare
Yêu cầu và thời gian chạy có hạn mức mỗi ngày (đặt lại lúc 07:00 giờ Việt Nam). Một buổi thi vài chục em dùng rất ít so với hạn mức. Phòng tự xóa sau tối đa 3 giờ khi kết thúc (8 giờ nếu chưa bắt đầu), không lưu dữ liệu học sinh lâu dài. Cô nhớ tải CSV trước khi đóng.
