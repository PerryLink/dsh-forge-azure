<div align="center">

# dsh-forge-azure

**DSH 0.4.x용 Azure DevOps Repos(dev.azure.com) Forge 공급자 플러그인**

DSH 0.4.x · v0.1.8 · Forge Provider · 런타임 의존성 없음

[简体中文](README.md) · [English](README-en.md) · [繁體中文](README-zh-TW.md) · [日本語](README-ja.md) · **한국어** · [हिन्दी](README-hi.md) · [Español](README-es.md) · [Português](README-pt.md) · [Français](README-fr.md) · [Deutsch](README-de.md) · [Русский](README-ru.md)

</div>

`dsh-forge-azure`(Cordis ID: `perrylink-forge-azure`)는 DSH 0.4.x `ctx.forge` 레지스트리용 Azure DevOps Repos(`dev.azure.com`) 공급자입니다. 3계층 `<organization>/<project>/<repository>` 구조를 정규화하여 PR 상태, 정책 검사, diff, 파일 조회, `markReady` 및 `merge`를 지원합니다.

## 핵심 기능

- **3계층 좌표 매핑**: `dev.azure.com` 및 구 `.visualstudio.com` 원격 주소와 PR 링크를 `owner: '<organization>/<project>'`, `name: '<repository>'`로 매핑합니다.
- **필수 `ForgeProvider` 완비**: PR 조회, diff, 파일 읽기, `markReady`, `merge` 메서드를 모두 구현합니다.
- **확장 훅 지원**: `fetchChecks`, `readDescription`, `snapshotBatchSize`를 제공합니다.
- **강화된 PAT 인증**: `AZURE_DEVOPS_TOKEN`을 `Authorization: Basic` 헤더로 전송하고 자동 리다이렉트를 차단(`redirect: 'manual'`)하며 오류 로그에서 토큰을 마스킹합니다.

## 통합 인터페이스

| 계층 | 지원 메서드 | 설명 |
| --- | --- | --- |
| 좌표 파싱 | `repositoryFromRemote`, `changeRequestFromUrl`, `changeRequestUrl` | `dev.azure.com` 원격 주소와 PR URL을 `ForgeRepository`로 변환합니다. |
| PR 읽기·파일 | `fetch`, `findByHead`, `readiness`, `diff`, `fileText`, `fileUrl` | PR 상태, 병합 가능성, diff 및 저장소 파일을 조회합니다. |
| PR 쓰기 | `markReady`, `merge` | 드래프트 PR 준비 전환 및 `merge` / `squash` / `rebase`를 수행합니다. |
| 선택 확장 | `fetchChecks`, `readDescription`, `snapshotBatchSize` | 정책 검사, PR 설명 및 배치 크기를 제공합니다. |

## 설치

요구 사항: DSH `>=0.3.0-rc.4 <0.4.0-0 || >=0.4.0-alpha.1 <0.5.0-0`, Node.js `^24.22.3 || >=26.13.1` (순수 ESM, 런타임 의존성 없음).

```bash
dsh plugin --profile <name> add dsh-forge-azure
```

최소 Code 권한을 가진 PAT를 `AZURE_DEVOPS_TOKEN` 환경 변수로 내보내세요. `ctx.forge`가 비활성화된 경우 동봉된 `cordis.forge-registry.patch.yml`을 함께 적용할 수 있습니다.

## 설정

| 키 | 기본값 | 설명 |
| --- | --- | --- |
| `hosts` | `["dev.azure.com"]` | 허용되는 Azure DevOps 호스트 목록입니다. |
| `tokenEnv` | `"AZURE_DEVOPS_TOKEN"` | Azure DevOps PAT를 읽을 환경 변수 이름입니다. |
| `organization` | `undefined` | 선택적 기본 조직 이름입니다. |
| `apiBaseUrl` | `undefined` | 테스트 또는 게이트웨이용 사용자 지정 REST API 기본 URL입니다. |
| `timeoutMs` | `15000` | 요청당 HTTP 타임아웃(밀리초)입니다. |

추가 제한 및 페이지네이션 옵션은 [docs/configuration.md](docs/configuration.md)를 참고하세요.

## 보안 및 개인정보

- **자격 증명 보호**: 토큰은 `Authorization: Basic` 헤더로만 전송되며 URL·로그에 노출되지 않고 HTTP 리다이렉트를 차단합니다.
- **검증 경계**: 로컬 모의 HTTP 및 실제 DSH `ForgeService` 통합 테스트를 통과했으나, 실제 Azure DevOps 조직 대상 라이브 쓰기는 미검증 상태이므로 테스트 저장소에서 먼저 확인하세요.
- **적용 범위**: 클라우드 `dev.azure.com`을 기본 대상으로 합니다.

## 문서 및 라이선스

- 중국어 마켓 안내: [docs/MARKET-zh.md](docs/MARKET-zh.md)
- 영문 마켓 안내: [docs/MARKET-en.md](docs/MARKET-en.md)
- 스크린샷 스토리보드: [docs/SCREENSHOT-STORYBOARD.md](docs/SCREENSHOT-STORYBOARD.md)
- 상세 설정 및 생태계: [docs/configuration.md](docs/configuration.md) · [docs/family.md](docs/family.md)
- 라이선스: Apache-2.0, [LICENSE](LICENSE) 참조
