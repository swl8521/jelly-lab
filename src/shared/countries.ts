import type { Lang } from "./language";
/**
 * The countries people mine for.
 *
 * Ranking is between countries, not people, so a browser picks one once and
 * everything it takes from the Moon counts for that country. The list is ISO
 * 3166-1 alpha-2 whole, because somebody is always from the place a short
 * list leaves out - which is also why the picker has a search box rather than
 * a scroll to the bottom.
 *
 * Each row is `code|한국어|English`. Both names are shown - whichever the
 * page is speaking - and both are searched whichever it is speaking, because
 * a player who types "korea" or "kr" should not have to know what the list
 * calls their country in the other language. `server/countries.mjs` holds the
 * same codes, and `server/countries.test.mjs` holds the two to each other.
 */
const TABLE = `
AD|안도라|Andorra
AE|아랍에미리트|United Arab Emirates
AF|아프가니스탄|Afghanistan
AG|앤티가 바부다|Antigua and Barbuda
AI|앵귈라|Anguilla
AL|알바니아|Albania
AM|아르메니아|Armenia
AO|앙골라|Angola
AQ|남극|Antarctica
AR|아르헨티나|Argentina
AS|아메리칸사모아|American Samoa
AT|오스트리아|Austria
AU|오스트레일리아|Australia
AW|아루바|Aruba
AX|올란드 제도|Aland Islands
AZ|아제르바이잔|Azerbaijan
BA|보스니아 헤르체고비나|Bosnia and Herzegovina
BB|바베이도스|Barbados
BD|방글라데시|Bangladesh
BE|벨기에|Belgium
BF|부르키나파소|Burkina Faso
BG|불가리아|Bulgaria
BH|바레인|Bahrain
BI|부룬디|Burundi
BJ|베냉|Benin
BL|생바르텔레미|Saint Barthelemy
BM|버뮤다|Bermuda
BN|브루나이|Brunei
BO|볼리비아|Bolivia
BQ|보네르|Bonaire
BR|브라질|Brazil
BS|바하마|Bahamas
BT|부탄|Bhutan
BV|부베섬|Bouvet Island
BW|보츠와나|Botswana
BY|벨라루스|Belarus
BZ|벨리즈|Belize
CA|캐나다|Canada
CC|코코스 제도|Cocos Islands
CD|콩고민주공화국|Congo (Kinshasa)
CF|중앙아프리카공화국|Central African Republic
CG|콩고공화국|Congo (Brazzaville)
CH|스위스|Switzerland
CI|코트디부아르|Cote d'Ivoire
CK|쿡 제도|Cook Islands
CL|칠레|Chile
CM|카메룬|Cameroon
CN|중국|China
CO|콜롬비아|Colombia
CR|코스타리카|Costa Rica
CU|쿠바|Cuba
CV|카보베르데|Cabo Verde
CW|퀴라소|Curacao
CX|크리스마스섬|Christmas Island
CY|키프로스|Cyprus
CZ|체코|Czechia
DE|독일|Germany
DJ|지부티|Djibouti
DK|덴마크|Denmark
DM|도미니카|Dominica
DO|도미니카공화국|Dominican Republic
DZ|알제리|Algeria
EC|에콰도르|Ecuador
EE|에스토니아|Estonia
EG|이집트|Egypt
EH|서사하라|Western Sahara
ER|에리트레아|Eritrea
ES|스페인|Spain
ET|에티오피아|Ethiopia
FI|핀란드|Finland
FJ|피지|Fiji
FK|포클랜드 제도|Falkland Islands
FM|미크로네시아|Micronesia
FO|페로 제도|Faroe Islands
FR|프랑스|France
GA|가봉|Gabon
GB|영국|United Kingdom
GD|그레나다|Grenada
GE|조지아|Georgia
GF|프랑스령 기아나|French Guiana
GG|건지|Guernsey
GH|가나|Ghana
GI|지브롤터|Gibraltar
GL|그린란드|Greenland
GM|감비아|Gambia
GN|기니|Guinea
GP|과들루프|Guadeloupe
GQ|적도기니|Equatorial Guinea
GR|그리스|Greece
GS|사우스조지아|South Georgia
GT|과테말라|Guatemala
GU|괌|Guam
GW|기니비사우|Guinea-Bissau
GY|가이아나|Guyana
HK|홍콩|Hong Kong
HM|허드 맥도널드 제도|Heard and McDonald Islands
HN|온두라스|Honduras
HR|크로아티아|Croatia
HT|아이티|Haiti
HU|헝가리|Hungary
ID|인도네시아|Indonesia
IE|아일랜드|Ireland
IL|이스라엘|Israel
IM|맨섬|Isle of Man
IN|인도|India
IO|영국령 인도양 지역|British Indian Ocean Territory
IQ|이라크|Iraq
IR|이란|Iran
IS|아이슬란드|Iceland
IT|이탈리아|Italy
JE|저지|Jersey
JM|자메이카|Jamaica
JO|요르단|Jordan
JP|일본|Japan
KE|케냐|Kenya
KG|키르기스스탄|Kyrgyzstan
KH|캄보디아|Cambodia
KI|키리바시|Kiribati
KM|코모로|Comoros
KN|세인트키츠 네비스|Saint Kitts and Nevis
KP|북한|North Korea
KR|대한민국|South Korea
KW|쿠웨이트|Kuwait
KY|케이맨 제도|Cayman Islands
KZ|카자흐스탄|Kazakhstan
LA|라오스|Laos
LB|레바논|Lebanon
LC|세인트루시아|Saint Lucia
LI|리히텐슈타인|Liechtenstein
LK|스리랑카|Sri Lanka
LR|라이베리아|Liberia
LS|레소토|Lesotho
LT|리투아니아|Lithuania
LU|룩셈부르크|Luxembourg
LV|라트비아|Latvia
LY|리비아|Libya
MA|모로코|Morocco
MC|모나코|Monaco
MD|몰도바|Moldova
ME|몬테네그로|Montenegro
MF|생마르탱|Saint Martin
MG|마다가스카르|Madagascar
MH|마셜 제도|Marshall Islands
MK|북마케도니아|North Macedonia
ML|말리|Mali
MM|미얀마|Myanmar
MN|몽골|Mongolia
MO|마카오|Macao
MP|북마리아나 제도|Northern Mariana Islands
MQ|마르티니크|Martinique
MR|모리타니|Mauritania
MS|몬트세랫|Montserrat
MT|몰타|Malta
MU|모리셔스|Mauritius
MV|몰디브|Maldives
MW|말라위|Malawi
MX|멕시코|Mexico
MY|말레이시아|Malaysia
MZ|모잠비크|Mozambique
NA|나미비아|Namibia
NC|뉴칼레도니아|New Caledonia
NE|니제르|Niger
NF|노퍽섬|Norfolk Island
NG|나이지리아|Nigeria
NI|니카라과|Nicaragua
NL|네덜란드|Netherlands
NO|노르웨이|Norway
NP|네팔|Nepal
NR|나우루|Nauru
NU|니우에|Niue
NZ|뉴질랜드|New Zealand
OM|오만|Oman
PA|파나마|Panama
PE|페루|Peru
PF|프랑스령 폴리네시아|French Polynesia
PG|파푸아뉴기니|Papua New Guinea
PH|필리핀|Philippines
PK|파키스탄|Pakistan
PL|폴란드|Poland
PM|생피에르 미클롱|Saint Pierre and Miquelon
PN|핏케언 제도|Pitcairn
PR|푸에르토리코|Puerto Rico
PS|팔레스타인|Palestine
PT|포르투갈|Portugal
PW|팔라우|Palau
PY|파라과이|Paraguay
QA|카타르|Qatar
RE|레위니옹|Reunion
RO|루마니아|Romania
RS|세르비아|Serbia
RU|러시아|Russia
RW|르완다|Rwanda
SA|사우디아라비아|Saudi Arabia
SB|솔로몬 제도|Solomon Islands
SC|세이셸|Seychelles
SD|수단|Sudan
SE|스웨덴|Sweden
SG|싱가포르|Singapore
SH|세인트헬레나|Saint Helena
SI|슬로베니아|Slovenia
SJ|스발바르 얀마옌|Svalbard and Jan Mayen
SK|슬로바키아|Slovakia
SL|시에라리온|Sierra Leone
SM|산마리노|San Marino
SN|세네갈|Senegal
SO|소말리아|Somalia
SR|수리남|Suriname
SS|남수단|South Sudan
ST|상투메 프린시페|Sao Tome and Principe
SV|엘살바도르|El Salvador
SX|신트마르턴|Sint Maarten
SY|시리아|Syria
SZ|에스와티니|Eswatini
TC|터크스 케이커스 제도|Turks and Caicos Islands
TD|차드|Chad
TF|프랑스령 남방 지역|French Southern Territories
TG|토고|Togo
TH|태국|Thailand
TJ|타지키스탄|Tajikistan
TK|토켈라우|Tokelau
TL|동티모르|Timor-Leste
TM|투르크메니스탄|Turkmenistan
TN|튀니지|Tunisia
TO|통가|Tonga
TR|튀르키예|Turkiye
TT|트리니다드 토바고|Trinidad and Tobago
TV|투발루|Tuvalu
TW|대만|Taiwan
TZ|탄자니아|Tanzania
UA|우크라이나|Ukraine
UG|우간다|Uganda
UM|미국령 군소 제도|U.S. Minor Outlying Islands
US|미국|United States
UY|우루과이|Uruguay
UZ|우즈베키스탄|Uzbekistan
VA|바티칸|Vatican City
VC|세인트빈센트 그레나딘|Saint Vincent and the Grenadines
VE|베네수엘라|Venezuela
VG|영국령 버진아일랜드|British Virgin Islands
VI|미국령 버진아일랜드|U.S. Virgin Islands
VN|베트남|Vietnam
VU|바누아투|Vanuatu
WF|월리스 푸투나|Wallis and Futuna
WS|사모아|Samoa
YE|예멘|Yemen
YT|마요트|Mayotte
ZA|남아프리카공화국|South Africa
ZM|잠비아|Zambia
ZW|짐바브웨|Zimbabwe
`;

export interface Country {
  /** ISO 3166-1 alpha-2, which is also what the server keeps score under. */
  code: string;
  /** The Korean name: shown while the page speaks Korean, searched always. */
  name: string;
  /** The English name: shown while the page speaks English, searched always. */
  english: string;
}

/** Every country, in Korean alphabetical order. */
export const COUNTRIES: Country[] = TABLE.trim().split("\n")
  .map(line => {
    const [code, name, english] = line.split("|");
    return { code, name, english };
  })
  .sort((a, b) => a.name.localeCompare(b.name, "ko"));

const BY_CODE = new Map(COUNTRIES.map(country => [country.code, country]));
/** The same countries in English alphabetical order, for the English picker. */
const IN_ENGLISH = [...COUNTRIES].sort((a, b) => a.english.localeCompare(b.english, "en"));

/** The country a code stands for, or undefined for one that is not a country. */
export function countryOf(code: unknown): Country | undefined {
  return typeof code === "string" ? BY_CODE.get(code.toUpperCase()) : undefined;
}

/** What one country is called in the language the page is speaking. */
export function countryLabel(country: Country, lang: Lang): string {
  return lang === "en" ? country.english : country.name;
}

/**
 * Where the country's flag drawing is served from.
 *
 * `scripts/copy-flags.mjs` puts the drawings there before the site is built,
 * so a code the package has no flag for simply gets no picture - which is why
 * every caller keeps the two letters underneath as what is read instead.
 */
export function flagUrl(code: unknown): string {
  return typeof code === "string" && /^[A-Za-z]{2}$/.test(code)
    ? `/flags/${code.toLowerCase()}.svg` : "";
}

/** What to show for a code, so an unknown one still reads as something. */
export function countryName(code: unknown, lang: Lang = "ko"): string {
  const country = countryOf(code);
  if (!country) return lang === "en" ? "Unknown" : "알 수 없음";
  return countryLabel(country, lang);
}

/**
 * The countries a search finds, best match first.
 *
 * A name that begins with what was typed comes before one that merely
 * contains it, so typing `미` puts 미국 above 아메리칸사모아. The code is
 * matched too, but only whole: `kr` is Korea, not every country with an r.
 * Both languages' names are searched whichever the page is speaking; only the
 * order the untyped list comes in follows the language.
 */
export function searchCountries(query: string, lang: Lang = "ko"): Country[] {
  const all = lang === "en" ? IN_ENGLISH : COUNTRIES;
  const want = query.trim().toLowerCase();
  if (!want) return all;
  const scored: { country: Country; rank: number }[] = [];

  for (const country of all) {
    const name = country.name.toLowerCase();
    const english = country.english.toLowerCase();
    const rank = country.code.toLowerCase() === want ? 0
      : name.startsWith(want) || english.startsWith(want) ? 1
      : name.includes(want) || english.includes(want) ? 2
      : 3;
    if (rank < 3) scored.push({ country, rank });
  }

  return scored.sort((a, b) => a.rank - b.rank).map(entry => entry.country);
}
