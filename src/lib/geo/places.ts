/**
 * Gazetteer data only — no logic lives here.
 *
 * Coordinates are [longitude, latitude] (d3-geo order). Aliases are matched by
 * `matcher.ts`: ASCII aliases as whole words (adjacent digits allowed, so
 * "LAX01" hits "lax"; spaces / "-" / "_" interchangeable or omitted), other
 * scripts as plain substrings. A longer alias beats a shorter one, so a
 * specific name ("us-west-2") wins over a generic one ("us-west").
 */

export type LonLat = [number, number];

export interface CityEntry {
  label: string;
  coord: LonLat;
  /** ISO 3166-1 alpha-2 */
  cc: string;
  aliases: readonly string[];
}

export interface CountryEntry {
  cc: string;
  /** Label of the city in CITIES used as this country's default position */
  hub: string;
  aliases: readonly string[];
}

export const CITIES: readonly CityEntry[] = [
  // ── Greater China ──────────────────────────────────────────────
  { label: "Shanghai", coord: [121.47, 31.23], cc: "CN", aliases: ["上海", "shanghai", "sha", "pvg", "华东"] },
  { label: "Beijing", coord: [116.4, 39.9], cc: "CN", aliases: ["北京", "beijing", "pek", "pkx", "华北"] },
  { label: "Tianjin", coord: [117.2, 39.13], cc: "CN", aliases: ["天津", "tianjin", "tsn"] },
  { label: "Guangzhou", coord: [113.26, 23.13], cc: "CN", aliases: ["广州", "guangzhou", "广东", "华南"] },
  { label: "Shenzhen", coord: [114.06, 22.54], cc: "CN", aliases: ["深圳", "shenzhen", "szx"] },
  { label: "Hangzhou", coord: [120.15, 30.28], cc: "CN", aliases: ["杭州", "hangzhou", "hgh", "浙江"] },
  { label: "Nanjing", coord: [118.8, 32.06], cc: "CN", aliases: ["南京", "nanjing", "nkg", "江苏"] },
  { label: "Zhenjiang", coord: [119.45, 32.2], cc: "CN", aliases: ["镇江", "zhenjiang"] },
  { label: "Zhengzhou", coord: [113.63, 34.75], cc: "CN", aliases: ["郑州", "zhengzhou", "cgo", "河南"] },
  { label: "Wuhan", coord: [114.3, 30.59], cc: "CN", aliases: ["武汉", "wuhan", "wuh", "华中"] },
  { label: "Chengdu", coord: [104.06, 30.67], cc: "CN", aliases: ["成都", "chengdu", "ctu", "四川", "西南"] },
  { label: "Chongqing", coord: [106.55, 29.56], cc: "CN", aliases: ["重庆", "chongqing", "ckg"] },
  { label: "Xi'an", coord: [108.94, 34.34], cc: "CN", aliases: ["西安", "xi'an", "xian", "xiy", "西北"] },
  { label: "Qingdao", coord: [120.38, 36.07], cc: "CN", aliases: ["青岛", "qingdao", "tao", "山东"] },
  { label: "Shenyang", coord: [123.43, 41.8], cc: "CN", aliases: ["沈阳", "shenyang", "东北"] },
  { label: "Fuzhou", coord: [119.3, 26.08], cc: "CN", aliases: ["福州", "fuzhou", "foc", "福建"] },
  { label: "Xiamen", coord: [118.09, 24.48], cc: "CN", aliases: ["厦门", "xiamen", "xmn"] },
  { label: "Hong Kong", coord: [114.17, 22.32], cc: "HK", aliases: ["香港", "hong kong", "hkg", "hk"] },
  { label: "Macau", coord: [113.54, 22.19], cc: "MO", aliases: ["澳门", "澳門", "macau", "macao", "mfm"] },
  { label: "Taipei", coord: [121.56, 25.03], cc: "TW", aliases: ["台北", "臺北", "taipei", "tpe"] },
  { label: "Taichung", coord: [120.68, 24.14], cc: "TW", aliases: ["台中", "臺中", "彰化", "taichung", "changhua", "rmq"] },
  { label: "Kaohsiung", coord: [120.3, 22.63], cc: "TW", aliases: ["高雄", "kaohsiung", "khh"] },

  // ── Asia-Pacific ───────────────────────────────────────────────
  { label: "Tokyo", coord: [139.69, 35.69], cc: "JP", aliases: ["东京", "東京", "tokyo", "nrt", "hnd", "tyo"] },
  { label: "Osaka", coord: [135.5, 34.69], cc: "JP", aliases: ["大阪", "osaka", "kix", "itm"] },
  { label: "Fukuoka", coord: [130.4, 33.59], cc: "JP", aliases: ["福冈", "福岡", "fukuoka"] },
  { label: "Seoul", coord: [126.98, 37.57], cc: "KR", aliases: ["首尔", "seoul", "icn", "gmp", "sel"] },
  { label: "Chuncheon", coord: [127.73, 37.88], cc: "KR", aliases: ["春川", "chuncheon"] },
  { label: "Singapore", coord: [103.82, 1.35], cc: "SG", aliases: ["新加坡", "singapore", "sin", "sgp", "sg"] },
  { label: "Kuala Lumpur", coord: [101.69, 3.14], cc: "MY", aliases: ["吉隆坡", "kuala lumpur", "kul"] },
  { label: "Johor Bahru", coord: [103.76, 1.49], cc: "MY", aliases: ["新山", "johor", "johor bahru", "jhb"] },
  { label: "Bangkok", coord: [100.5, 13.75], cc: "TH", aliases: ["曼谷", "bangkok", "bkk"] },
  { label: "Hanoi", coord: [105.85, 21.03], cc: "VN", aliases: ["河内", "hanoi", "han"] },
  { label: "Ho Chi Minh", coord: [106.7, 10.78], cc: "VN", aliases: ["胡志明", "ho chi minh", "hcmc", "hcm", "saigon", "sgn"] },
  { label: "Jakarta", coord: [106.85, -6.2], cc: "ID", aliases: ["雅加达", "jakarta", "cgk", "jkt"] },
  { label: "Manila", coord: [120.98, 14.6], cc: "PH", aliases: ["马尼拉", "manila", "mnl"] },
  { label: "Mumbai", coord: [72.88, 19.08], cc: "IN", aliases: ["孟买", "mumbai", "bombay", "bom"] },
  { label: "New Delhi", coord: [77.21, 28.61], cc: "IN", aliases: ["新德里", "德里", "delhi", "new delhi"] },
  { label: "Bangalore", coord: [77.59, 12.97], cc: "IN", aliases: ["班加罗尔", "bangalore", "bengaluru", "blr"] },
  { label: "Chennai", coord: [80.27, 13.08], cc: "IN", aliases: ["金奈", "chennai", "maa"] },
  { label: "Sydney", coord: [151.21, -33.87], cc: "AU", aliases: ["悉尼", "sydney", "syd"] },
  { label: "Melbourne", coord: [144.96, -37.81], cc: "AU", aliases: ["墨尔本", "melbourne", "mel"] },
  { label: "Brisbane", coord: [153.03, -27.47], cc: "AU", aliases: ["布里斯班", "brisbane", "bne"] },
  { label: "Perth", coord: [115.86, -31.95], cc: "AU", aliases: ["珀斯", "perth"] },
  { label: "Auckland", coord: [174.76, -36.85], cc: "NZ", aliases: ["奥克兰", "auckland", "akl"] },

  // ── North America ──────────────────────────────────────────────
  { label: "Los Angeles", coord: [-118.24, 34.05], cc: "US", aliases: ["洛杉矶", "los angeles", "lax", "la", "美西", "加州", "california", "us-west"] },
  { label: "San Jose", coord: [-121.89, 37.34], cc: "US", aliases: ["圣何塞", "硅谷", "san jose", "sjc", "sj", "silicon valley", "santa clara", "fremont"] },
  { label: "San Francisco", coord: [-122.42, 37.77], cc: "US", aliases: ["旧金山", "三藩市", "san francisco", "sfo", "sf"] },
  { label: "Seattle", coord: [-122.33, 47.61], cc: "US", aliases: ["西雅图", "华盛顿州", "seattle", "sea", "washington state"] },
  { label: "Oregon", coord: [-122.68, 45.52], cc: "US", aliases: ["俄勒冈", "波特兰", "oregon", "portland", "pdx", "hillsboro", "us-west-2"] },
  { label: "Las Vegas", coord: [-115.14, 36.17], cc: "US", aliases: ["拉斯维加斯", "内华达", "las vegas", "vegas", "las", "nevada"] },
  { label: "Phoenix", coord: [-112.07, 33.45], cc: "US", aliases: ["凤凰城", "亚利桑那", "phoenix", "phx", "arizona"] },
  { label: "Salt Lake City", coord: [-111.89, 40.76], cc: "US", aliases: ["盐湖城", "犹他", "salt lake", "slc", "utah"] },
  { label: "Denver", coord: [-104.99, 39.74], cc: "US", aliases: ["丹佛", "科罗拉多", "denver", "colorado"] },
  { label: "Dallas", coord: [-96.8, 32.78], cc: "US", aliases: ["达拉斯", "德州", "德克萨斯", "dallas", "dfw", "texas"] },
  { label: "Austin", coord: [-97.74, 30.27], cc: "US", aliases: ["奥斯汀", "austin"] },
  { label: "Houston", coord: [-95.37, 29.76], cc: "US", aliases: ["休斯顿", "houston", "iah"] },
  { label: "Kansas City", coord: [-94.58, 39.1], cc: "US", aliases: ["堪萨斯", "密苏里", "kansas city", "kansas", "mci", "missouri"] },
  { label: "Chicago", coord: [-87.63, 41.88], cc: "US", aliases: ["芝加哥", "伊利诺伊", "chicago", "ord", "illinois"] },
  { label: "Columbus", coord: [-82.99, 39.96], cc: "US", aliases: ["哥伦布", "俄亥俄", "columbus", "cmh", "ohio", "us-east-2"] },
  { label: "Atlanta", coord: [-84.39, 33.75], cc: "US", aliases: ["亚特兰大", "atlanta", "atl"] },
  { label: "Miami", coord: [-80.19, 25.76], cc: "US", aliases: ["迈阿密", "佛罗里达", "miami", "mia", "florida"] },
  { label: "Ashburn", coord: [-77.49, 39.04], cc: "US", aliases: ["阿什本", "弗吉尼亚", "华盛顿", "ashburn", "iad", "virginia", "us-east"] },
  { label: "New York", coord: [-74.01, 40.71], cc: "US", aliases: ["纽约", "美东", "new york", "nyc", "ny", "jfk", "lga"] },
  { label: "New Jersey", coord: [-74.17, 40.74], cc: "US", aliases: ["新泽西", "new jersey", "nj", "newark", "ewr", "piscataway", "secaucus"] },
  { label: "Boston", coord: [-71.06, 42.36], cc: "US", aliases: ["波士顿", "boston", "bos"] },
  { label: "Buffalo", coord: [-78.88, 42.89], cc: "US", aliases: ["水牛城", "布法罗", "buffalo", "buf"] },
  { label: "Hawaii", coord: [-157.86, 21.31], cc: "US", aliases: ["夏威夷", "檀香山", "hawaii", "honolulu", "hnl"] },
  { label: "Toronto", coord: [-79.38, 43.65], cc: "CA", aliases: ["多伦多", "toronto", "yyz"] },
  { label: "Vancouver", coord: [-123.12, 49.28], cc: "CA", aliases: ["温哥华", "vancouver", "yvr"] },
  { label: "Montreal", coord: [-73.57, 45.5], cc: "CA", aliases: ["蒙特利尔", "魁北克", "montreal", "quebec", "beauharnois", "bhs", "yul"] },
  { label: "Mexico City", coord: [-99.13, 19.43], cc: "MX", aliases: ["墨西哥城", "克雷塔罗", "mexico city", "queretaro", "mex"] },

  // ── South America ──────────────────────────────────────────────
  { label: "Sao Paulo", coord: [-46.63, -23.55], cc: "BR", aliases: ["圣保罗", "sao paulo", "são paulo", "gru"] },
  { label: "Buenos Aires", coord: [-58.38, -34.6], cc: "AR", aliases: ["布宜诺斯艾利斯", "buenos aires", "eze"] },
  { label: "Santiago", coord: [-70.67, -33.45], cc: "CL", aliases: ["santiago", "scl"] },
  { label: "Bogota", coord: [-74.07, 4.71], cc: "CO", aliases: ["波哥大", "bogota", "bogotá", "bog"] },
  { label: "Lima", coord: [-77.04, -12.05], cc: "PE", aliases: ["利马", "lima"] },

  // ── Europe ─────────────────────────────────────────────────────
  { label: "Frankfurt", coord: [8.68, 50.11], cc: "DE", aliases: ["法兰克福", "frankfurt", "fra"] },
  { label: "Dusseldorf", coord: [6.77, 51.23], cc: "DE", aliases: ["杜塞尔多夫", "dusseldorf", "düsseldorf", "dus"] },
  { label: "Nuremberg", coord: [11.08, 49.45], cc: "DE", aliases: ["纽伦堡", "nuremberg", "nurnberg", "nürnberg", "nbg"] },
  { label: "Falkenstein", coord: [12.37, 50.48], cc: "DE", aliases: ["法尔肯施泰因", "falkenstein", "fsn"] },
  { label: "Berlin", coord: [13.4, 52.52], cc: "DE", aliases: ["柏林", "berlin", "ber"] },
  { label: "Munich", coord: [11.58, 48.14], cc: "DE", aliases: ["慕尼黑", "munich", "münchen", "muc"] },
  { label: "London", coord: [-0.13, 51.51], cc: "GB", aliases: ["伦敦", "london", "lhr", "lon"] },
  { label: "Manchester", coord: [-2.24, 53.48], cc: "GB", aliases: ["曼彻斯特", "manchester"] },
  { label: "Amsterdam", coord: [4.9, 52.37], cc: "NL", aliases: ["阿姆斯特丹", "amsterdam", "ams"] },
  { label: "Paris", coord: [2.35, 48.86], cc: "FR", aliases: ["巴黎", "paris", "cdg"] },
  { label: "Roubaix", coord: [3.17, 50.69], cc: "FR", aliases: ["鲁贝", "roubaix", "rbx", "gravelines"] },
  { label: "Strasbourg", coord: [7.75, 48.58], cc: "FR", aliases: ["斯特拉斯堡", "strasbourg", "sbg"] },
  { label: "Marseille", coord: [5.37, 43.3], cc: "FR", aliases: ["马赛", "marseille", "mrs"] },
  { label: "Brussels", coord: [4.35, 50.85], cc: "BE", aliases: ["布鲁塞尔", "brussels", "bru"] },
  { label: "Luxembourg", coord: [6.13, 49.61], cc: "LU", aliases: ["卢森堡", "luxembourg"] },
  { label: "Zurich", coord: [8.54, 47.37], cc: "CH", aliases: ["苏黎世", "zurich", "zürich", "zrh"] },
  { label: "Geneva", coord: [6.14, 46.2], cc: "CH", aliases: ["日内瓦", "geneva", "gva"] },
  { label: "Milan", coord: [9.19, 45.46], cc: "IT", aliases: ["米兰", "milan", "milano", "mxp"] },
  { label: "Rome", coord: [12.5, 41.9], cc: "IT", aliases: ["罗马", "rome", "roma", "fco"] },
  { label: "Madrid", coord: [-3.7, 40.42], cc: "ES", aliases: ["马德里", "madrid", "mad"] },
  { label: "Barcelona", coord: [2.17, 41.39], cc: "ES", aliases: ["巴塞罗那", "barcelona", "bcn"] },
  { label: "Lisbon", coord: [-9.14, 38.72], cc: "PT", aliases: ["里斯本", "lisbon", "lisboa", "lis"] },
  { label: "Dublin", coord: [-6.26, 53.35], cc: "IE", aliases: ["都柏林", "dublin", "dub"] },
  { label: "Stockholm", coord: [18.07, 59.33], cc: "SE", aliases: ["斯德哥尔摩", "stockholm", "arn"] },
  { label: "Oslo", coord: [10.75, 59.91], cc: "NO", aliases: ["奥斯陆", "oslo", "osl"] },
  { label: "Copenhagen", coord: [12.57, 55.68], cc: "DK", aliases: ["哥本哈根", "copenhagen", "cph"] },
  { label: "Helsinki", coord: [24.94, 60.17], cc: "FI", aliases: ["赫尔辛基", "helsinki", "hel"] },
  { label: "Warsaw", coord: [21.01, 52.23], cc: "PL", aliases: ["华沙", "warsaw", "waw"] },
  { label: "Prague", coord: [14.44, 50.08], cc: "CZ", aliases: ["布拉格", "prague", "prg"] },
  { label: "Vienna", coord: [16.37, 48.21], cc: "AT", aliases: ["维也纳", "vienna", "vie"] },
  { label: "Budapest", coord: [19.04, 47.5], cc: "HU", aliases: ["布达佩斯", "budapest", "bud"] },
  { label: "Bucharest", coord: [26.1, 44.43], cc: "RO", aliases: ["布加勒斯特", "bucharest", "otp"] },
  { label: "Sofia", coord: [23.32, 42.7], cc: "BG", aliases: ["索非亚", "sofia", "sof"] },
  { label: "Athens", coord: [23.73, 37.98], cc: "GR", aliases: ["雅典", "athens", "ath"] },
  { label: "Kyiv", coord: [30.52, 50.45], cc: "UA", aliases: ["基辅", "kyiv", "kiev", "kbp"] },
  { label: "Moscow", coord: [37.62, 55.76], cc: "RU", aliases: ["莫斯科", "moscow", "mow", "svo", "dme"] },
  { label: "Saint Petersburg", coord: [30.34, 59.93], cc: "RU", aliases: ["圣彼得堡", "saint petersburg", "st petersburg", "spb"] },
  { label: "Vladivostok", coord: [131.89, 43.12], cc: "RU", aliases: ["海参崴", "符拉迪沃斯托克", "vladivostok", "vvo"] },
  { label: "Istanbul", coord: [28.98, 41.01], cc: "TR", aliases: ["伊斯坦布尔", "istanbul", "ist"] },

  // ── Middle East / Africa / Central Asia ────────────────────────
  { label: "Dubai", coord: [55.27, 25.2], cc: "AE", aliases: ["迪拜", "dubai", "dxb"] },
  { label: "Riyadh", coord: [46.68, 24.71], cc: "SA", aliases: ["利雅得", "riyadh", "ruh"] },
  { label: "Tel Aviv", coord: [34.78, 32.09], cc: "IL", aliases: ["特拉维夫", "tel aviv", "tlv"] },
  { label: "Cairo", coord: [31.24, 30.04], cc: "EG", aliases: ["开罗", "cairo", "cai"] },
  { label: "Johannesburg", coord: [28.05, -26.2], cc: "ZA", aliases: ["约翰内斯堡", "johannesburg", "jnb"] },
  { label: "Cape Town", coord: [18.42, -33.92], cc: "ZA", aliases: ["开普敦", "cape town", "cpt"] },
  { label: "Almaty", coord: [76.95, 43.24], cc: "KZ", aliases: ["阿拉木图", "almaty", "ala"] },
];

/**
 * Country-level names. Used only when no city matched and the node's region flag
 * gave nothing either. Two-letter codes that collide with everyday English words
 * (in, it, id, my, at, be, no, ca, …) are deliberately left out.
 */
export const COUNTRIES: readonly CountryEntry[] = [
  { cc: "CN", hub: "Shanghai", aliases: ["中国", "china", "cn", "prc"] },
  { cc: "HK", hub: "Hong Kong", aliases: [] },
  { cc: "MO", hub: "Macau", aliases: [] },
  { cc: "TW", hub: "Taipei", aliases: ["台湾", "台灣", "taiwan", "tw"] },
  { cc: "JP", hub: "Tokyo", aliases: ["日本", "japan", "jp"] },
  { cc: "KR", hub: "Seoul", aliases: ["韩国", "南韩", "korea", "kr"] },
  { cc: "SG", hub: "Singapore", aliases: [] },
  { cc: "MY", hub: "Kuala Lumpur", aliases: ["马来西亚", "malaysia"] },
  { cc: "TH", hub: "Bangkok", aliases: ["泰国", "thailand", "th"] },
  { cc: "VN", hub: "Hanoi", aliases: ["越南", "vietnam", "vn"] },
  { cc: "ID", hub: "Jakarta", aliases: ["印尼", "印度尼西亚", "indonesia"] },
  { cc: "PH", hub: "Manila", aliases: ["菲律宾", "philippines", "ph"] },
  { cc: "IN", hub: "Mumbai", aliases: ["印度", "india"] },
  { cc: "AU", hub: "Sydney", aliases: ["澳大利亚", "澳洲", "australia", "au"] },
  { cc: "NZ", hub: "Auckland", aliases: ["新西兰", "new zealand", "nz"] },
  { cc: "US", hub: "Los Angeles", aliases: ["美国", "united states", "america", "usa", "us"] },
  { cc: "CA", hub: "Toronto", aliases: ["加拿大", "canada"] },
  { cc: "MX", hub: "Mexico City", aliases: ["墨西哥", "mexico"] },
  { cc: "BR", hub: "Sao Paulo", aliases: ["巴西", "brazil", "br"] },
  { cc: "AR", hub: "Buenos Aires", aliases: ["阿根廷", "argentina"] },
  { cc: "CL", hub: "Santiago", aliases: ["智利", "chile"] },
  { cc: "CO", hub: "Bogota", aliases: ["哥伦比亚", "colombia"] },
  { cc: "PE", hub: "Lima", aliases: ["秘鲁", "peru"] },
  { cc: "GB", hub: "London", aliases: ["英国", "united kingdom", "britain", "england", "uk", "gb"] },
  { cc: "DE", hub: "Frankfurt", aliases: ["德国", "germany", "de"] },
  { cc: "FR", hub: "Paris", aliases: ["法国", "france", "fr"] },
  { cc: "NL", hub: "Amsterdam", aliases: ["荷兰", "netherlands", "holland", "nl"] },
  { cc: "BE", hub: "Brussels", aliases: ["比利时", "belgium"] },
  { cc: "LU", hub: "Luxembourg", aliases: [] },
  { cc: "CH", hub: "Zurich", aliases: ["瑞士", "switzerland", "ch"] },
  { cc: "IT", hub: "Milan", aliases: ["意大利", "italy"] },
  { cc: "ES", hub: "Madrid", aliases: ["西班牙", "spain", "es"] },
  { cc: "PT", hub: "Lisbon", aliases: ["葡萄牙", "portugal", "pt"] },
  { cc: "IE", hub: "Dublin", aliases: ["爱尔兰", "ireland", "ie"] },
  { cc: "SE", hub: "Stockholm", aliases: ["瑞典", "sweden", "se"] },
  { cc: "NO", hub: "Oslo", aliases: ["挪威", "norway"] },
  { cc: "DK", hub: "Copenhagen", aliases: ["丹麦", "denmark", "dk"] },
  { cc: "FI", hub: "Helsinki", aliases: ["芬兰", "finland", "fi"] },
  { cc: "PL", hub: "Warsaw", aliases: ["波兰", "poland", "pl"] },
  { cc: "CZ", hub: "Prague", aliases: ["捷克", "czech", "czechia", "cz"] },
  { cc: "AT", hub: "Vienna", aliases: ["奥地利", "austria"] },
  { cc: "HU", hub: "Budapest", aliases: ["匈牙利", "hungary"] },
  { cc: "RO", hub: "Bucharest", aliases: ["罗马尼亚", "romania", "ro"] },
  { cc: "BG", hub: "Sofia", aliases: ["保加利亚", "bulgaria", "bg"] },
  { cc: "GR", hub: "Athens", aliases: ["希腊", "greece", "gr"] },
  { cc: "UA", hub: "Kyiv", aliases: ["乌克兰", "ukraine", "ua"] },
  { cc: "RU", hub: "Moscow", aliases: ["俄罗斯", "russia", "ru"] },
  { cc: "TR", hub: "Istanbul", aliases: ["土耳其", "turkey", "turkiye", "türkiye", "tr"] },
  { cc: "AE", hub: "Dubai", aliases: ["阿联酋", "emirates", "uae", "ae"] },
  { cc: "SA", hub: "Riyadh", aliases: ["沙特", "saudi"] },
  { cc: "IL", hub: "Tel Aviv", aliases: ["以色列", "israel", "il"] },
  { cc: "EG", hub: "Cairo", aliases: ["埃及", "egypt", "eg"] },
  { cc: "ZA", hub: "Johannesburg", aliases: ["南非", "south africa", "za"] },
  { cc: "KZ", hub: "Almaty", aliases: ["哈萨克斯坦", "kazakhstan", "kz"] },
];
