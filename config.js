// =====================================================================
//  CẤU HÌNH CHUNG — sửa file này cho đúng game của bang
// =====================================================================
//  monPhai: danh sách môn phái (tối đa 25 vì giới hạn của Discord)
//    id    : mã nội bộ — KHÔNG đổi sau khi đã có người đăng ký
//    name  : tên hiển thị
//    he    : nhóm / vai trò (tùy chọn, chỉ để hiển thị)
//    color : màu thẻ trên trang web
//    emoji : biểu tượng hiện trong tin nhắn điểm danh. Có thể là emoji thường (🐉) hoặc
//            emoji riêng của server dạng <:ten:123456789> (gõ \:ten: trong Discord để lấy mã)
//  Sửa xong nhớ vào web → ⚙️ Cài đặt → "Đăng ký lệnh Discord" để cập nhật lệnh /dangky.
// =====================================================================
export default {
  monPhai: [
    // Nghịch Thủy Hàn
    { id: 'huyetha',   name: 'Huyết Hà',   color: '#dc2626', emoji: '<:HuyetHa:1576198395532410951>' }, // đỏ
    { id: 'toaimong',  name: 'Toái Mộng',  color: '#8ec5f5', emoji: '<:ToaiMongI:1576198414478082168>' }, // xanh dương pastel
    { id: 'thiety',    name: 'Thiết Y',    color: '#c2652a', emoji: '<:ThietY:1576198409377812590>' }, // cam đất
    { id: 'huyenco',   name: 'Huyền Cơ',   color: '#f2d45c', emoji: '<:HuyenCo:1576198390755106867>' }, // vàng nhạt
    { id: 'thantuong', name: 'Thần Tương', color: '#1e3a8a', emoji: '<:ThanTuong:1576198404843774123>' }, // xanh dương đậm
    { id: 'tovan',     name: 'Tố Vấn',     color: '#f472b6', emoji: '<:ToVan:1576198381599072377>' }, // hồng
    { id: 'longngam',  name: 'Long Ngâm',  color: '#16a34a', emoji: '<:LongNgam:1576198400506986657>' }, // xanh lá
    { id: 'cuulinh',   name: 'Cửu Linh',   color: '#8b5cf6', emoji: '<:CuuLinh:1576198385872932994>' }, // tím
  ],

  // Nội dung tin nhắn điểm danh
  announce: {
    pingRoleId: '1451100953246957598',            // role được tag khi mở điểm danh ('' = không tag)
    author: 'LIÊN ĐOÀN HYPER SABER',               // dòng nhỏ trên cùng
    headingEmoji: '<a:run:1373030838505312327>',  // emoji trước tiêu đề lớn
    heading: 'XÁC NHẬN THAM GIA BANG CHIẾN',
    // Giờ tập trung mặc định khi mở điểm danh mà không điền giotaptrung
    defaultMeetTime: '19:30',
    // Đoạn ghi chú dưới giờ tập trung (hỗ trợ **in đậm**; tag người dùng dạng <@ID>)
    note: 'Bang chiến mỗi tuần sẽ **luân phiên các thành viên trong Saber cho phù hợp**, vì vậy học việc hay thành viên bang chỉ là cái tên gọi không có gì quan trọng đối với chúng ta.\nMọi người được tag và đọc thông báo rồi thì react dùm Bé Gấu nhaaaa',
  },

  // Ảnh banner hiện ở cuối tin nhắn điểm danh: tên file trong thư mục public (VD 'banner.png')
  // hoặc link ảnh đầy đủ. Để trống '' nếu không dùng.
  bannerImage: 'banner.jpg',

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

  // Lệnh đồng bộ (/dongbo hoặc nút trên web): ai đã rời server hoặc không xem được kênh này
  // thì bị xóa khỏi danh sách thành viên. Tìm kênh theo tên, chỉ so chữ và số (bỏ qua emoji,
  // dấu ﹕ ⋅ - …), nên '💬﹕chat⋅saber' khớp với 'chat saber'. Muốn chắc chắn thì đặt biến
  // môi trường SYNC_CHANNEL_ID = ID kênh.
  syncChannelName: '💬﹕chat⋅saber',
};
