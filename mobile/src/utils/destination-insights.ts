import type { AppIconName } from '@/theme/tokens';

export const INSIGHT_AUTO_SWIPE_MS = 10_000;

export type DestinationInsightKind = 'GENERAL' | 'FUN_FACT';

export type DestinationInsightSlide = {
  id: string;
  kind: DestinationInsightKind;
  badge: string;
  icon: AppIconName;
  text: string;
};

export type InsightDestinationLike = {
  destination_id: string;
  name: string;
  region?: string;
  country?: string;
  tagline?: string;
  description?: string;
  avg_daily_budget_vnd?: number;
  highlights?: string[];
  places_count?: number;
};

const CURATED_DESTINATION_INSIGHTS: Record<string, DestinationInsightSlide[]> = {
  dalat: [
    {
      id: 'dalat-gen-1',
      kind: 'GENERAL',
      badge: 'Thông tin chung',
      icon: 'info',
      text: 'Nằm ở độ cao ~1.500m trên cao nguyên Lâm Viên, Đà Lạt mát mẻ quanh năm (14°–24°C), lý tưởng nhất từ tháng 11 đến tháng 4.',
    },
    {
      id: 'dalat-fact-1',
      kind: 'FUN_FACT',
      badge: 'Sự thật thú vị',
      icon: 'bulb',
      text: 'Đà Lạt từng nổi tiếng là "Thành phố không đèn giao thông" suốt nhiều thập kỷ nhờ địa hình đồi dốc và hệ thống vòng xoay liên hoàn.',
    },
    {
      id: 'dalat-fact-2',
      kind: 'FUN_FACT',
      badge: 'Sự thật thú vị',
      icon: 'pine',
      text: 'Thành phố lưu giữ hơn 1.500 biệt thự kiến trúc Pháp cổ ẩn mình giữa rừng thông, được bác sĩ Alexandre Yersin khám phá từ năm 1893.',
    },
    {
      id: 'dalat-gen-2',
      kind: 'GENERAL',
      badge: 'Thông tin chung',
      icon: 'compass',
      text: 'Điểm nhấn nổi bật: Hồ Xuân Hương, hồ Tuyền Lâm, đồi chè Cầu Đất, cà phê săn mây buổi sớm và ẩm thực đêm cao nguyên ấm nóng.',
    },
    {
      id: 'dalat-fact-3',
      kind: 'FUN_FACT',
      badge: 'Sự thật thú vị',
      icon: 'coffee',
      text: 'Vùng Cầu Đất (Đà Lạt) là một trong những thủ phủ cà phê Arabica hảo hạng và vùng trồng hoa cắt cành lớn nhất Việt Nam.',
    },
  ],
  danang: [
    {
      id: 'danang-gen-1',
      kind: 'GENERAL',
      badge: 'Thông tin chung',
      icon: 'info',
      text: 'Thành phố biển năng động miền Trung, kết hợp bãi biển Mỹ Khê, bán đảo Sơn Trà, Ngũ Hành Sơn và Bà Nà Hills — đẹp nhất tháng 2–8.',
    },
    {
      id: 'danang-fact-1',
      kind: 'FUN_FACT',
      badge: 'Sự thật thú vị',
      icon: 'bulb',
      text: 'Cầu Rồng dài 666m bắc qua sông Hàn sẽ phun lửa và phun nước vào lúc 21:00 mỗi tối thứ Sáu, thứ Bảy và Chủ Nhật hằng tuần.',
    },
    {
      id: 'danang-fact-2',
      kind: 'FUN_FACT',
      badge: 'Sự thật thú vị',
      icon: 'mountains',
      text: 'Bán đảo Sơn Trà là nơi cư trú quý hiếm của loài Voọc chà vá chân nâu — được mệnh danh là "Nữ hoàng linh trưởng".',
    },
    {
      id: 'danang-gen-2',
      kind: 'GENERAL',
      badge: 'Thông tin chung',
      icon: 'food',
      text: 'Ẩm thực đặc trưng không nên bỏ lỡ: Mì Quảng, bánh tráng cuốn thịt heo, bún chả cá và hải sản tươi sống ven biển.',
    },
  ],
  hoian: [
    {
      id: 'hoian-gen-1',
      kind: 'GENERAL',
      badge: 'Thông tin chung',
      icon: 'info',
      text: 'Di sản Văn hóa Thế giới được UNESCO công nhận năm 1999, nổi tiếng với phố cổ đèn lồng bên sông Hoài và biển An Bàng yên bình.',
    },
    {
      id: 'hoian-fact-1',
      kind: 'FUN_FACT',
      badge: 'Sự thật thú vị',
      icon: 'bulb',
      text: 'Hình ảnh Chùa Cầu 400 năm tuổi ở Hội An được in trang trọng trên mặt sau của tờ tiền polymer mệnh giá 20.000 VNĐ.',
    },
    {
      id: 'hoian-fact-2',
      kind: 'FUN_FACT',
      badge: 'Sự thật thú vị',
      icon: 'sparkle',
      text: 'Mỗi đêm rằm âm lịch (14 hằng tháng), cả phố cổ tắt đèn điện và lung linh hoàn toàn dưới ánh đèn lồng và hoa đăng sông Hoài.',
    },
    {
      id: 'hoian-fact-3',
      kind: 'FUN_FACT',
      badge: 'Sự thật thú vị',
      icon: 'food',
      text: 'Sợi mì Cao Lầu truyền thống Hội An được trộn tro củi Cù Lao Chàm và nước giếng cổ Bá Lễ tạo độ dai vàng đặc trưng khó nơi nào có.',
    },
  ],
  phuquoc: [
    {
      id: 'phuquoc-gen-1',
      kind: 'GENERAL',
      badge: 'Thông tin chung',
      icon: 'info',
      text: 'Hòn đảo lớn nhất Việt Nam tại vịnh Thái Lan, nổi bật với Bãi Sao cát trắng, quần đảo An Thới và mùa khô nắng đẹp từ tháng 11 đến tháng 4.',
    },
    {
      id: 'phuquoc-fact-1',
      kind: 'FUN_FACT',
      badge: 'Sự thật thú vị',
      icon: 'bulb',
      text: 'Cáp treo Hòn Thơm dài gần 7.900m tại Phú Quốc từng lập kỷ lục Guinness là tuyến cáp treo 3 dây vượt biển dài nhất thế giới.',
    },
    {
      id: 'phuquoc-fact-2',
      kind: 'FUN_FACT',
      badge: 'Sự thật thú vị',
      icon: 'sun',
      text: 'Phú Quốc là một trong số ít điểm đến ở Việt Nam mà bạn có thể ngắm mặt trời lặn tròn rực rỡ xuống thẳng mặt biển phía Tây.',
    },
    {
      id: 'phuquoc-gen-2',
      kind: 'GENERAL',
      badge: 'Thông tin chung',
      icon: 'compass',
      text: 'Trải nghiệm đặc sắc: lặn ngắm san hô quần đảo An Thới, thăm nhà thùng nước mắm truyền thống, vườn tiêu và chợ đêm Dương Đông.',
    },
  ],
  hanoi: [
    {
      id: 'hanoi-gen-1',
      kind: 'GENERAL',
      badge: 'Thông tin chung',
      icon: 'info',
      text: 'Thủ đô hơn 1.000 năm văn hiến với Hồ Hoàn Kiếm, 36 phố phường, Văn Miếu, Hồ Tây — đẹp nhất vào mùa thu (tháng 9–11) và mùa xuân.',
    },
    {
      id: 'hanoi-fact-1',
      kind: 'FUN_FACT',
      badge: 'Sự thật thú vị',
      icon: 'coffee',
      text: 'Cà phê trứng trứ danh Hà Nội ra đời năm 1946 khi sữa tươi khan hiếm, ông Nguyễn Văn Giảng đã sáng tạo dùng lòng đỏ trứng đánh bông.',
    },
    {
      id: 'hanoi-fact-2',
      kind: 'FUN_FACT',
      badge: 'Sự thật thú vị',
      icon: 'bulb',
      text: 'Tên các con phố cổ bắt đầu bằng chữ "Hàng" (Hàng Bạc, Hàng Gai, Hàng Mã…) từng phản ánh chính xác nghề thủ công chuyên biệt của phố đó.',
    },
    {
      id: 'hanoi-gen-2',
      kind: 'GENERAL',
      badge: 'Thông tin chung',
      icon: 'food',
      text: 'Thiên đường ẩm thực đường phố: phở bò sáng sớm, bún chả nướng than hoa, bánh cuốn nóng, chả cá Lã Vọng và cốm làng Vòng.',
    },
  ],
  hcmc: [
    {
      id: 'hcmc-gen-1',
      kind: 'GENERAL',
      badge: 'Thông tin chung',
      icon: 'info',
      text: 'Đô thị năng động bậc nhất Việt Nam, giao hòa giữa di sản kiến trúc hơn 300 năm ở Quận 1, bảo tàng nghệ thuật và nhịp sống xuyên đêm.',
    },
    {
      id: 'hcmc-fact-1',
      kind: 'FUN_FACT',
      badge: 'Sự thật thú vị',
      icon: 'bulb',
      text: 'Bưu điện Trung tâm TP.HCM được hoàn thành năm 1891 với kết cấu vòm thép đặc trưng do xưởng của kỹ sư Gustave Eiffel thiết kế.',
    },
    {
      id: 'hcmc-fact-2',
      kind: 'FUN_FACT',
      badge: 'Sự thật thú vị',
      icon: 'coffee',
      text: 'Cà phê sữa đá vỉa hè và văn hóa "cà phê bệt" công viên 30/4 là nét sinh hoạt đặc trưng làm nên nhịp điệu thân thiện của Sài Gòn.',
    },
    {
      id: 'hcmc-gen-2',
      kind: 'GENERAL',
      badge: 'Thông tin chung',
      icon: 'food',
      text: 'Ẩm thực phong phú mọi khung giờ: cơm tấm sườn bì chả, hủ tiếu Nam Vang, bánh mì Sài Gòn, ốc đêm và cà phê đặc sản Thảo Điền.',
    },
  ],
  nhatrang: [
    {
      id: 'nhatrang-gen-1',
      kind: 'GENERAL',
      badge: 'Thông tin chung',
      icon: 'info',
      text: 'Vịnh biển xanh trong quanh năm với đường bờ biển Trần Phú dài 7km, quần đảo Hòn Mun và thời tiết đẹp nhất từ tháng 1 đến tháng 8.',
    },
    {
      id: 'nhatrang-fact-1',
      kind: 'FUN_FACT',
      badge: 'Sự thật thú vị',
      icon: 'sun',
      text: 'Nha Trang sở hữu trung bình hơn 300 ngày nắng mỗi năm và là một trong những vịnh biển đẹp hàng đầu thế giới với hệ san hô phong phú.',
    },
    {
      id: 'nhatrang-fact-2',
      kind: 'FUN_FACT',
      badge: 'Sự thật thú vị',
      icon: 'bulb',
      text: 'Tháp Bà Ponagar được xây dựng từ thế kỷ VIII–XIII bằng gạch nung xếp khít đến mức gần như không thấy mạch vữa suốt hơn nghìn năm.',
    },
    {
      id: 'nhatrang-gen-2',
      kind: 'GENERAL',
      badge: 'Thông tin chung',
      icon: 'food',
      text: 'Đặc sản địa phương nổi tiếng: bún cá sứa, nem nướng Ninh Hòa, bánh căn hải sản và trải nghiệm tắm bùn khoáng thiên nhiên.',
    },
  ],
  sapa: [
    {
      id: 'sapa-gen-1',
      kind: 'GENERAL',
      badge: 'Thông tin chung',
      icon: 'info',
      text: 'Thị trấn vùng cao ở độ cao ~1.600m giữa dãy Hoàng Liên Sơn, nổi tiếng với đỉnh Fansipan, thung lũng Mường Hoa và mùa lúa chín tháng 9–10.',
    },
    {
      id: 'sapa-fact-1',
      kind: 'FUN_FACT',
      badge: 'Sự thật thú vị',
      icon: 'mountains',
      text: 'Đỉnh Fansipan cao 3.143m được mệnh danh là "Nóc nhà Đông Dương" và có thể chinh phục chỉ trong ~15 phút bằng cáp treo xuyên mây.',
    },
    {
      id: 'sapa-fact-2',
      kind: 'FUN_FACT',
      badge: 'Sự thật thú vị',
      icon: 'bulb',
      text: 'Trong cùng một ngày ở Sa Pa, du khách có thể cảm nhận đủ bốn mùa: se lạnh buổi sớm, nắng nhẹ trưa, sương mù chiều và lạnh sâu về đêm.',
    },
    {
      id: 'sapa-gen-2',
      kind: 'GENERAL',
      badge: 'Thông tin chung',
      icon: 'food',
      text: 'Trải nghiệm bản địa đáng nhớ: trekking bản Cát Cát – Tả Van, săn mây đèo Ô Quy Hồ và thưởng thức lẩu cá tầm, đồ nướng bếp than.',
    },
  ],
};

function formatCompactBudget(vnd?: number): string {
  if (!vnd || vnd <= 0) return '';
  if (vnd >= 1_000_000) {
    const m = vnd / 1_000_000;
    return `${Number.isInteger(m) ? m : m.toFixed(1)}tr VNĐ`;
  }
  return `${Math.round(vnd / 1000)}k VNĐ`;
}

export function getDestinationInsights(
  destination?: InsightDestinationLike | null,
): DestinationInsightSlide[] {
  if (!destination) return CURATED_DESTINATION_INSIGHTS.dalat;

  const key = (destination.destination_id || '').trim().toLowerCase();
  const curated = CURATED_DESTINATION_INSIGHTS[key];
  if (curated && curated.length > 0) {
    return curated;
  }

  // Destination-agnostic fallback slides for any custom or live worldwide city
  const slides: DestinationInsightSlide[] = [];
  const locationLabel = [destination.region, destination.country].filter(Boolean).join(', ');
  const overview =
    destination.description?.trim() ||
    destination.tagline?.trim() ||
    `${destination.name}${locationLabel ? ` (${locationLabel})` : ''} là điểm đến giàu trải nghiệm văn hóa, cảnh quan và ẩm thực bản địa.`;

  slides.push({
    id: `${key || 'dest'}-gen-1`,
    kind: 'GENERAL',
    badge: 'Thông tin chung',
    icon: 'info',
    text: overview,
  });

  if (destination.highlights && destination.highlights.length > 0) {
    slides.push({
      id: `${key || 'dest'}-gen-2`,
      kind: 'GENERAL',
      badge: 'Điểm nổi bật',
      icon: 'compass',
      text: `Gợi ý nổi bật tại ${destination.name}: ${destination.highlights.slice(0, 4).join(', ')}.`,
    });
  }

  const budgetLabel = formatCompactBudget(destination.avg_daily_budget_vnd);
  slides.push({
    id: `${key || 'dest'}-fact-1`,
    kind: 'FUN_FACT',
    badge: 'Mẹo khám phá',
    icon: 'bulb',
    text: budgetLabel
      ? `Chi phí tham khảo tại ${destination.name} khoảng ~${budgetLabel}/ngày — bạn có thể nhờ Trợ lý AI lên lịch trình tối ưu theo giờ mở cửa.`
      : `Mẹo nhỏ: kết hợp bản đồ trực quan và Trợ lý AI để gom cụm các điểm tham quan gần nhau tại ${destination.name}, tiết kiệm thời gian di chuyển.`,
  });

  return slides;
}

export function getNextInsightIndex(current: number, total: number, delta = 1): number {
  if (total <= 0) return 0;
  return ((current + delta) % total + total) % total;
}
