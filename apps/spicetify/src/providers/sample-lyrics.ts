export interface SampleLyricsPreset {
  id: string;
  label: string;
  description: string;
  rawLrc: string;
}

export const SAMPLE_LYRICS_PRESETS: readonly SampleLyricsPreset[] = [
  {
    id: "sample-vi",
    label: "Mẫu Việt (EN + Pinyin)",
    description: "Lời gốc Tiếng Việt kèm 2 lớp phụ Tiếng Anh và Pinyin",
    rawLrc: `[ti:Demo Tiếng Việt]
[00:02.00]Gió chiều khẽ lướt qua khung cửa nhỏ
[00:02.00]The evening breeze gently brushes past the small window
[00:02.00]wǎn fēng qīng qīng fú guò xiǎo chuāng biān
[00:08.50]Ánh đèn phố sáng lên giữa màn sương
[00:08.50]Streetlights glow softly through the mist
[00:08.50]jiē dēng zài bó wù zhōng liàng qǐ lái
[00:15.00]Nghe giai điệu cũ lòng thấy bình yên
[00:15.00]Listening to an old melody brings peace to my heart
[00:15.00]tīng zhe jiù xuán lǜ xīn lǐ hěn píng jìng
[00:22.00]Hẹn gặp lại nhau vào một ngày nắng đẹp
[00:22.00]Let us meet again on a bright sunny day
[00:22.00]yuē dìng zài qíng lǎng de yī tiān chóng féng`,
  },
  {
    id: "sample-en",
    label: "Mẫu Anh (VI + Pinyin)",
    description: "Lời gốc Tiếng Anh kèm 2 lớp phụ Tiếng Việt và Pinyin",
    rawLrc: `[ti:Demo English]
[00:02.00]Quiet footsteps under the midnight rain
[00:02.00]Bước chân lặng lẽ dưới cơn mưa nửa đêm
[00:02.00]wǔ yè yǔ zhōng qīng qīng de jiǎo bù shēng
[00:08.50]City lights reflect on the silver road
[00:08.50]Ánh đèn thành phố phản chiếu trên con đường ánh bạc
[00:08.50]chéng shì dēng huǒ yìng zài yín sè lù miàn
[00:15.00]Hold on to the warmth inside this song
[00:15.00]Giữ lấy hơi ấm trong giai điệu này nhé
[00:15.00]liú zhù zhè shǒu gē lǐ de wēn nuǎn
[00:22.00]Tomorrow morning will bring a clear sky
[00:22.00]Sáng mai sẽ mang đến bầu trời trong xanh
[00:22.00]míng tiān qīng chén huì yǒu qíng lǎng tiān kōng`,
  },
  {
    id: "sample-zh",
    label: "Mẫu Trung (Pinyin + EN)",
    description: "Lời gốc Tiếng Trung kèm 2 lớp phụ Pinyin và Tiếng Anh",
    rawLrc: `[ti:Demo 中文]
[00:02.00]微风轻轻吹过安静的夜晚
[00:02.00]wēi fēng qīng qīng chuī guò ān jìng de yè wǎn
[00:02.00]A gentle breeze blows through the quiet night
[00:08.50]远处的星光洒在湖面上
[00:08.50]yuǎn chù de xīng guāng sǎ zài hú miàn shàng
[00:08.50]Distant starlight scatters across the lake
[00:15.00]熟悉的声音陪我慢慢走
[00:15.00]shú xī de shēng yīn péi wǒ màn màn zǒu
[00:15.00]A familiar melody walks slowly beside me
[00:22.00]把此刻温柔记在心里面
[00:22.00]bǎ cǐ kè wēn róu jì zài xīn lǐ miàn
[00:22.00]Keep this gentle moment inside my heart`,
  },
  {
    id: "sample-static",
    label: "Mẫu lời tĩnh",
    description: "Lời không có timestamp để kiểm tra chế độ lời tĩnh",
    rawLrc: `Một buổi chiều yên ả bên ly cà phê nóng
Ngoài kia dòng người vẫn vội vã đi qua
Chỉ cần bật một bản nhạc quen thuộc
Mọi muộn phiền dường như tan biến`,
  },
];
