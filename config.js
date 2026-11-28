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
    { id: 'huyetha',   name: 'Huyết Hà',   color: '#dc2626' }, // đỏ
    { id: 'toaimong',  name: 'Toái Mộng',  color: '#8ec5f5' }, // xanh dương pastel
    { id: 'thiety',    name: 'Thiết Y',    color: '#c2652a' }, // cam đất
    { id: 'huyenco',   name: 'Huyền Cơ',   color: '#f2d45c' }, // vàng nhạt
    { id: 'thantuong', name: 'Thần Tương', color: '#1e3a8a' }, // xanh dương đậm
    { id: 'tovan',     name: 'Tố Vấn',     color: '#f472b6' }, // hồng
    { id: 'longngam',  name: 'Long Ngâm',  color: '#16a34a' }, // xanh lá
    { id: 'cuulinh',   name: 'Cửu Linh',   color: '#8b5cf6' }, // tím
  ],

  // Bố cục xếp đội: mỗi đoàn gồm bao nhiêu team, mỗi team bao nhiêu người
  groups: [
    { name: 'Đoàn 1', teams: 5 },
    { name: 'Đoàn 2', teams: 5 },
  ],
  teamSize: 6,

  // Lựa chọn cho ô "Làn?" và "Vai trò đội" trên mỗi team — sửa tùy ý theo chiến thuật của bang
  lanes: ['Mid', 'Top', 'Bot'],
  teamRoles: ['Def', 'Push', 'Mid', 'Flex'],

  // Vai trò mong muốn mà thành viên chọn khi đăng ký (tối đa 25). Mặc định giống vai trò đội.
  playerRoles: ['Def', 'Push', 'Mid', 'Flex'],

  // Độ dài tối đa của nickname
  maxNicknameLength: 32,
};
