// =====================================================================
//  CẤU HÌNH CHUNG — sửa file này cho đúng game của bang
// =====================================================================
//  monPhai: danh sách môn phái (tối đa 25 vì giới hạn của Discord)
//    id    : mã nội bộ — KHÔNG đổi sau khi đã có người đăng ký
//    name  : tên hiển thị
//    he    : nhóm / vai trò (tùy chọn, chỉ để hiển thị)
//    color : màu thẻ trên trang web
//  Sửa xong nhớ vào web → ⚙️ Cài đặt → "Đăng ký lệnh Discord" để cập nhật lệnh /dangky.
// =====================================================================
export default {
  monPhai: [
    // Nghịch Thủy Hàn
    { id: 'huyetha',   name: 'Huyết Hà',   color: '#ef4444' },
    { id: 'toaimong',  name: 'Toái Mộng',  color: '#a78bfa' },
    { id: 'thiety',    name: 'Thiết Y',    color: '#f59e0b' },
    { id: 'huyenco',   name: 'Huyền Cơ',   color: '#38bdf8' },
    { id: 'thantuong', name: 'Thần Tương', color: '#facc15' },
    { id: 'tovan',     name: 'Tố Vấn',     color: '#4ade80' },
    { id: 'longngam',  name: 'Long Ngâm',  color: '#2563eb' },
    { id: 'cuulinh',   name: 'Cửu Linh',   color: '#ec4899' },
  ],

  // Số đội tạo sẵn khi mở một đợt điểm danh mới
  defaultTeamCount: 2,

  // Độ dài tối đa của nickname
  maxNicknameLength: 32,
};
