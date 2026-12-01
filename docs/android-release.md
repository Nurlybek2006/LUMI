# LUMI Android релизі

| Жинақ | Android package ID | Файл | Қолтаңба |
| --- | --- | --- | --- |
| Жергілікті Debug | `app.lumi.journal.dev` | APK, USB және Metro | Debug кілті |
| Жергілікті Release | `app.lumi.journal` | APK, JavaScript пен ресурстар ішінде | Қолтаңба кейін қойылады |
| EAS `release-apk` | `app.lumi.journal` | ARM APK | Жобаның қолданыстағы EAS Android кілті |
| EAS `production` | `app.lumi.journal` | AAB | Play Console тіркеген жүктеу кілтіне сәйкестігін тексеріңіз |

## Windows-та жергілікті APK құрастыру

```powershell
$env:JAVA_HOME = 'C:\Program Files\Android\Android Studio\jbr'
$env:ANDROID_HOME = "$env:LOCALAPPDATA\Android\Sdk"
$env:APP_VARIANT = 'production'
npx expo prebuild --platform android --no-install --no-clean
.\android\gradlew.bat -p android :app:assembleRelease '-PreactNativeArchitectures=arm64-v8a,armeabi-v7a'
```

Gradle нәтижесі `android/app/build/outputs/apk/release/app-release-unsigned.apk` ішінде жатады. Release Hermes bytecode пен ресурстарды жинаққа қосады. Expo Dev Launcher тек Debug үшін қосылады. PIN мен биометрияны тексеру қолданбаның ортақ түбірлік экранында қалады.

Windows-та Ninja ұзын жолға байланысты `mkdir` қатесін берсе, жергілікті `android/app/build.gradle` файлындағы `android.externalNativeBuild.cmake.buildStagingDirectory` мәніне қысқа жол беріңіз. Бұл жобада `C:/b` қолданылады. `defaultConfig.externalNativeBuild.cmake.arguments` ішіне `-DCMAKE_OBJECT_PATH_MAX=260` параметрін беріп, сол Gradle тапсырмасын қайта іске қосыңыз.

## Бұрын орнатылған LUMI-ді жаңарту

1. Бұрынғы EAS APK-ның және жаңа APK-ның қолтаңбаларын Android SDK құралымен салыстырыңыз. Орнатылған жинақ басқа арнадан келсе, сол жинақтың нақты сертификатын салыстырыңыз.

   ```powershell
   $tools = "$env:ANDROID_HOME\build-tools\37.0.0"
   & "$tools\apksigner.bat" verify --print-certs .\previous-eas.apk
   & "$tools\apksigner.bat" verify --print-certs .\dist\LUMI-2.0.0-release.apk
   ```

2. Қолтаңбасы жоқ жергілікті APK-ға бұрынғы EAS кілтімен ғана қол қойыңыз. Түпнұсқа кілтті Expo жобасынан алу жолы төмендегі ресми құжатта берілген. Құпиясөздерді терминал командасына немесе Git-ке енгізбеңіз. `apksigner` оларды интерактивті сұрай алады. [EAS тіркелгі деректерін жергілікті ортаға алу](https://docs.expo.dev/app-signing/syncing-credentials/)

   ```powershell
   & "$tools\zipalign.exe" -c -P 16 4 .\android\app\build\outputs\apk\release\app-release-unsigned.apk
   & "$tools\apksigner.bat" sign --ks 'C:\private\original-eas.jks' --out .\dist\LUMI-2.0.0-release.apk .\android\app\build\outputs\apk\release\app-release-unsigned.apk
   ```

   EAS арқылы қол қою қажет болса, `eas build --platform android --profile release-apk --non-interactive` командасын қолданыңыз. Тіркелгі деректерін басқару кезінде қолданыстағы кілтті таңдаңыз.

3. SHA-256 сертификат ізі сәйкес болып, жаңа `versionCode` үлкен болғанда ғана `adb install -r .distLUMI-2.0.0-release.apk` арқылы жаңартыңыз. Немесе APK-ны телефонға көшіріп, файл менеджерінен ашыңыз. Сәйкессіздік қатесі шықса, орнатылған қолданбаны және оның деректерін сақтаңыз.
4. Орнатқан соң USB-ді ажыратып, Metro-ны жабуға болады. Ұшақ режимінде жаңа жазба сақтап, қолданбаны қайта ашып көріңіз. Күнтізбе, жергілікті еске салғыш, PIN, биометрия және экран суретін тексеріңіз. Құлыптаулы кезде `lumi://` сілтемесі ашылса да, мәліметтер PIN немесе биометриядан кейін ғана көрінуі керек.

## Google Play тексеру тізімі

- `production` профилімен AAB жинаңыз. `app.lumi.journal` идентификаторын сақтап, `versionCode` мәнін Play Console-дағы соңғы жүктелген кодтан жоғары ұстаңыз. Play App Signing кілті құрылғыдағы APK-ға қол қояды, жүктеу кілті AAB жіберу үшін пайдаланылады. Бұрынғы EAS орнатылымдары Play жинағына жаңара алуы керек болса, Play App Signing кілтін таңдар алдында сертификат сәйкестігін тексеріңіз. [Play App Signing](https://support.google.com/googleplay/android-developer/answer/9842756)
- Android телефон нұсқасын жүктеу үшін target API кемінде 36 болсын. APK ZIP туралануын, native ELF сегменттерін және 16 КБ құрылғыдағы іске қосылуды тексеріңіз. [Target API саясаты](https://support.google.com/googleplay/android-developer/answer/11926878) [16 КБ беттер](https://developer.android.com/guide/practices/page-sizes)
- Құпиялық саясатына ашық URL дайындаңыз. SQLite пен суреттердің құрылғыда сақталуын, PIN мен биометрияны, хабарламаларды, пайдаланушы қолмен экспорттаған сақтық көшірмені сипаттаңыз. Соңғы AAB, оның рұқсаттары және барлық SDK негізінде Data safety нысанын толтырыңыз. [Data safety](https://support.google.com/googleplay/android-developer/answer/10787469)
- Дүкенге атау, қысқа және толық сипаттама, белгіше, экран суреттері және feature graphic дайындаңыз. IARC жас рейтингі мен мақсатты аудиторияны көрсетіңіз. [Дүкен материалдары](https://support.google.com/googleplay/android-developer/answer/9866151) [Контент рейтингі](https://support.google.com/googleplay/android-developer/answer/9859655)
- Алдымен ішкі сынақ трегін пайдаланыңыз. 2023 жылғы 13 қарашадан кейін ашылған жеке әзірлеуші аккаунтына production рұқсатын сұрар алдында кемінде 12 сынақшының 14 күн үздіксіз қатысқан жабық сынағы қажет. [Тестілеу талаптары](https://support.google.com/googleplay/android-developer/answer/14151465)
