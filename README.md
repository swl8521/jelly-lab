# MOON

[지도 데이터·측정·재생성](docs/MAP_MOON.md) · [구형 달](docs/SPHERE_MOON.md) · [인터넷 생명체](docs/CREATURES.md).

달 하늘의 화성을 누르면 화성 궤도로 이동합니다. 계속 확대하면 표면으로 내려가고, **관측 시각**을 바꾸면 화성의 하늘색과 천체 위치가 달라집니다.

화성 자료는 [NASA PDS MOLA 전역 고도](https://pds-geosciences.wustl.edu/mgs/urn-nasa-pds-mgs_mola_topography_derived/meg016/)와 [바이킹 MDIM 2.1 영상](https://www.planetary.org/space-images/color-map-of-mars-viking-mdim-2-1)을 사용합니다. 고도 파일은 `node scripts/make-mars-height.mjs megt90n000eb.img`로 다시 만들 수 있습니다.

## 배포

절차와 점검 목록은 [`server/SELF_HOSTING.md`](server/SELF_HOSTING.md)를 참고하세요.

```sh
npm run build
npm run serve:dist   # http://127.0.0.1:3200 에서 빌드 결과 확인
```

## 실행

저장소의 `.nvmrc`에 지정된 Node.js를 사용합니다.

```sh
npm ci
npm run dev
```
