<div align="center">

# dsh-forge-azure

**DSH 0.4.x के लिए Azure DevOps Repos (dev.azure.com) फ़ोर्ज प्रदाता प्लगइन**

DSH 0.4.x · v0.1.7 · Forge Provider · शून्य रनटाइम निर्भरता

[简体中文](README.md) · [English](README-en.md) · [繁體中文](README-zh-TW.md) · [日本語](README-ja.md) · [한국어](README-ko.md) · **हिन्दी** · [Español](README-es.md) · [Português](README-pt.md) · [Français](README-fr.md) · [Deutsch](README-de.md) · [Русский](README-ru.md)

</div>

`dsh-forge-azure` (Cordis ID: `perrylink-forge-azure`) DSH 0.4.x के `ctx.forge` रजिस्ट्री के लिए Azure DevOps Repos (`dev.azure.com`) प्रदाता लागू करता है। यह तीन-स्तरीय `<organization>/<project>/<repository>` को मानकीकृत कर PR स्थिति, पॉलिसी जाँच, diff, फ़ाइल पठन, `markReady` और `merge` प्रदान करता है।

## मुख्य क्षमताएँ

- **तीन-स्तरीय निर्देशांक मैपिंग**: `dev.azure.com` और पुराने `.visualstudio.com` रिमोट व PR लिंक को `owner: '<organization>/<project>'` और `name: '<repository>'` में बदलता है।
- **संपूर्ण `ForgeProvider` सतह**: सभी आवश्यक PR पठन, diff, फ़ाइल, `markReady` और `merge` विधियाँ उपलब्ध कराता है।
- **जाँच और विवरण विस्तार**: `fetchChecks`, `readDescription` और `snapshotBatchSize` का समर्थन करता है।
- **सुरक्षित PAT प्रमाणीकरण**: `AZURE_DEVOPS_TOKEN` को `Authorization: Basic` हेडर से भेजता है, रीडायरेक्ट रोकता है (`redirect: 'manual'`) और लॉग से टोकन छुपाता है।

## एकीकरण सतह

| स्तर | समर्थित विधियाँ | विवरण |
| --- | --- | --- |
| निर्देशांक पार्सिंग | `repositoryFromRemote`, `changeRequestFromUrl`, `changeRequestUrl` | `dev.azure.com` रिमोट और PR लिंक को `ForgeRepository` में मैप करता है। |
| PR पठन व फ़ाइलें | `fetch`, `findByHead`, `readiness`, `diff`, `fileText`, `fileUrl` | PR स्थिति, मर्ज तैयारी, diff और फ़ाइल सामग्री पढ़ता है। |
| PR लेखन | `markReady`, `merge` | ड्राफ़्ट PR सक्रिय करता है और `merge` / `squash` / `rebase` चलाता है। |
| वैकल्पिक विस्तार | `fetchChecks`, `readDescription`, `snapshotBatchSize` | पॉलिसी जाँच, विवरण और बैच आकार प्रदान करता है। |

## इंस्टॉलेशन

आवश्यकताएँ: DSH `>=0.3.0-rc.4 <0.4.0-0 || >=0.4.0-alpha.1 <0.5.0-0`, Node.js `^24.22.3 || >=26.13.1` (शुद्ध ESM, कोई रनटाइम निर्भरता नहीं)।

```bash
dsh plugin --profile <name> add dsh-forge-azure
```

न्यूनतम Code अनुमति वाला PAT `AZURE_DEVOPS_TOKEN` में सेट करें; यदि `ctx.forge` सक्रिय नहीं है तो बंडल `cordis.forge-registry.patch.yml` भी सक्षम करें।

## कॉन्फ़िगरेशन

| कुंजी | डिफ़ॉल्ट | विवरण |
| --- | --- | --- |
| `hosts` | `["dev.azure.com"]` | स्वीकृत Azure DevOps होस्ट सूची। |
| `tokenEnv` | `"AZURE_DEVOPS_TOKEN"` | Azure DevOps PAT रखने वाले पर्यावरण चर का नाम। |
| `organization` | `undefined` | वैकल्पिक डिफ़ॉल्ट संगठन नाम। |
| `apiBaseUrl` | `undefined` | परीक्षण या कस्टम गेटवे हेतु REST API बेस URL। |
| `timeoutMs` | `15000` | प्रति अनुरोध HTTP टाइमआउट (मिलीसेकंड)। |

अन्य सीमा और पेजिनेशन विकल्प [docs/configuration.md](docs/configuration.md) में देखें।

## सुरक्षा और गोपनीयता

- **क्रेडेंशियल सुरक्षा**: टोकन केवल `Authorization: Basic` हेडर में जाते हैं, URL/लॉग से बाहर रहते हैं और रीडायरेक्ट पर अग्रेषित नहीं होते।
- **सत्यापन सीमा**: स्थानीय मॉक HTTP और वास्तविक DSH `ForgeService` परीक्षण उत्तीर्ण हैं; लाइव Azure DevOps संगठन पर लेखन परीक्षण अभी शेष है—पहले टेस्ट रिपॉजिटरी में जाँचें।
- **दायरा**: क्लाउड `dev.azure.com` के लिए डिज़ाइन किया गया है।

## दस्तावेज़ और लाइसेंस

- चीनी मार्केट विवरण: [docs/MARKET-zh.md](docs/MARKET-zh.md)
- अंग्रेज़ी मार्केट विवरण: [docs/MARKET-en.md](docs/MARKET-en.md)
- स्क्रीनशॉट स्टोरीबोर्ड: [docs/SCREENSHOT-STORYBOARD.md](docs/SCREENSHOT-STORYBOARD.md)
- विस्तृत कॉन्फ़िगरेशन और परिवार: [docs/configuration.md](docs/configuration.md) · [docs/family.md](docs/family.md)
- लाइसेंस: Apache-2.0, [LICENSE](LICENSE) देखें
