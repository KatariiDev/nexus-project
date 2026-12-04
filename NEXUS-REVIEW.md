# Kế hoạch và đối chiếu Nexus

## Phạm vi

Nexus là ứng dụng quản lý dự án nội bộ. Ưu tiên của giao diện là đọc trạng thái nhanh, tìm được việc cần xử lý và hoàn thành thao tác trên cả máy tính lẫn điện thoại. Hai ảnh trong ghi chú được dùng làm bằng chứng cho hai lỗi cụ thể của giao diện dự án. Mô hình Admin/Member và chức Chủ dự án được đối chiếu theo các ghi chú mới nhất. Đăng nhập và đăng ký giữ giao diện hiện có.

## Trình tự thực hiện

1. **Đối chiếu giao diện với backend.** Kiểm tra route, trạng thái hiển thị, thao tác ghi cơ sở dữ liệu, schema và RLS riêng cho từng nhóm quyền. Ưu tiên những tính năng đã có nút bấm nhưng chưa có schema đi kèm trong repo.
2. **Ổn định luồng dữ liệu.** Tạo bucket riêng tư, chốt quyền đọc dự án, tách lời mời khỏi thành viên đã tham gia, thực thi phê duyệt trong một giao dịch, chuyển đồng hồ nhiệm vụ về máy chủ và giữ khả năng thử lại khi thao tác lỗi.
3. **Làm mới giao diện.** Dùng shell, điều hướng, tiêu đề, thẻ, bảng, biểu mẫu và bảng màu chung cho thành viên và quản trị. Giữ chỗ cho nội dung nghiệp vụ trên màn hình nhỏ. Dùng biểu đồ và số liệu thật làm điểm nhấn ở Tổng quan.
4. **Kiểm tra và phát hành.** Chạy build, lint và kiểm tra Edge với dữ liệu mẫu. Dùng một cơ sở dữ liệu thử để chạy migration và đối chiếu quyền, giao dịch, lời mời và mốc 12 giờ. Trên Supabase staging, kiểm tra Storage API, Realtime và lịch Cron thật trước khi phát hành frontend cùng migration.

## Đối chiếu ghi chú của nhóm

| Nhóm | Kết quả trong repo | Điều kiện nghiệm thu trên staging |
| --- | --- | --- |
| Dự án và quyền | Workspace dùng Admin/Member, Chủ dự án quản lý dự án mình phụ trách. Thành viên mặc định vào danh sách dự án của mình. Phạm vi chưa tham gia dùng bản xem tóm tắt, có lọc và nút Xin tham gia. Admin xem toàn workspace. Timeline lọc theo dự án đã tham gia. | Dùng một Admin, một Chủ dự án và một Member chưa tham gia. Đối chiếu danh sách, bộ lọc, Timeline, quyền đổi trạng thái và khả năng đọc dữ liệu chi tiết. |
| Tạo và phê duyệt dự án | Tạo dự án ở trang Dự án. Form bỏ các ô chỉ đọc, gom thiết lập tùy chọn, kiểm tra giới hạn 10.000 coin. Member gửi đơn, Admin xem nội dung trước khi duyệt. Nếu thao tác tạo lỗi, đơn vẫn chờ duyệt. | Gửi đơn hợp lệ, một đơn trùng mã và một đơn cũ vượt ngân sách. Chỉ đơn thành công tạo dự án, gửi lời mời và hiện toast đã duyệt. |
| Xin tham gia và lời mời | Đơn được lưu, thông báo dẫn tới tab Hoạt động. Người được mời chưa nằm trong danh sách thành viên. Họ chấp nhận hoặc từ chối ở banner đầu dự án. Mặc định 3 ngày, Admin chỉnh từ 1 đến 30 ngày. Có tìm kiếm, đếm ngược, hủy và mời lại sau khi hết hạn. | Kiểm tra gửi trùng, hủy, lời mời hết hạn, mời lại và chấp nhận khi đăng nhập đúng người. Đối chiếu mã và tên Chủ dự án trong form. |
| Nhiệm vụ | Tạo trong dự án hiện tại, mặc định Cần thực hiện, form bỏ giờ ước tính. Chỉ Chủ dự án hoặc Admin tạo/sửa/xóa. Member có thể dùng bình luận, checklist và gửi nhiệm vụ của mình chờ duyệt. Nút Cập nhật lưu tiêu đề và mô tả cùng lúc. Kanban giữ DragOverlay. | Chạy lần lượt ở vai trò Member và Chủ dự án. Thử tick, kéo-thả, trả về, hoàn thành, xóa hàng loạt và kiểm tra toast khi API từ chối. |
| Phản hồi nhiệm vụ | Công việc của tôi có nhóm Chờ phản hồi, Chờ duyệt và Đã từ chối. Người được giao có thể nhận hoặc nhập lý do từ chối, Chủ dự án nhận thông báo. Máy chủ tự nhận các lượt phân công chưa phản hồi sau 12 giờ, theo lịch chạy mỗi phút. | Tạo nhiều người được giao trên cùng nhiệm vụ. Kiểm tra một người từ chối, một người tự nhận, log chỉ xuất hiện một lần cho mỗi lượt, và lịch chạy khi các trình duyệt đều đóng. |
| Tài liệu | Tài liệu nằm trong chi tiết dự án. Bucket `project-documents` riêng tư, giới hạn 20 MB mỗi tệp, tải xuống bằng URL ký. Kéo-thả nhiều tệp và hiển thị lỗi theo từng tệp. | Qua Storage API, tải PDF, ảnh, Word, Excel và video. Kiểm tra vượt dung lượng, URL ký, quyền xóa và người ngoài dự án. |
| Tổng quan và quản trị | Feed, khối lượng và biểu đồ tính theo dự án được xem. Admin có hai biểu đồ, danh sách dự án cần chú ý và xếp hạng theo tiến độ. Sidebar cố định trên máy tính, mở theo yêu cầu trên điện thoại. | Thử dữ liệu trống, dự án không có nhiệm vụ, nhiệm vụ quá hạn và nút chuyển từ bảng xếp hạng sang dự án. |
| Điều hướng và thông báo | Header hiện tên trang. Menu avatar chỉ có mục Cài đặt cho hồ sơ. Dropdown thông báo rộng tối đa 420 px. Link nhiệm vụ mở tab tương ứng cùng drawer. Menu dự án tự tránh mép màn hình. Nhân sự là tên điều hướng, Báo cáo và QuickCreate đã được loại khỏi luồng chính. | Kiểm tra 320–1440 px và cả hai giao diện màu. Mở menu dự án sát đáy, thông báo từ cả header và trang Thông báo, drawer Công việc của tôi và điều hướng quản trị. |

## Phát hành

- Dùng [migration bổ sung](supabase/migrations/20261204000000_project_workflows.sql) trên staging trước. Migration `20261018000000_clean_reset_and_schema.sql` dành cho môi trường trống vì có lệnh xóa bảng. Với cơ sở dữ liệu đang có dữ liệu, kiểm tra lịch sử migration và các policy đã được tạo thủ công trước khi áp dụng.
- Kiểm tra bucket riêng tư `project-documents`, bản ghi `nexus-accept-overdue-tasks` trong Supabase Cron và tài khoản ở từng vai trò. Sau đó kiểm tra thao tác từ giao diện với cùng phiên bản backend.
- Điều kiện phát hành là thao tác lưu thực sự thành công ở Supabase và kết quả đúng sau tải lại hoặc ở một phiên khác. Ưu tiên gỡ lỗi ngay nếu lời mời, tác vụ Cron hoặc phát Realtime trên môi trường thật có kết quả khác dữ liệu thử.
