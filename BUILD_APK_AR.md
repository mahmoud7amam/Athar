# بناء نسخة أَثَر التجريبية ونسخة Release الموقّعة

المشروع يحتوي على واجهة PWA ومشروع Android TWA. ملف Debug مخصص للاختبار فقط، وليس للنشر في Google Play.

## متطلبات البناء
- Android Gradle Plugin 8.9.1 وGradle 8.11.1.
- JDK 17 وAndroid SDK Platform 36 وBuild Tools 36.0.0.
- `applicationId`: `app.vercel.athar_silk.twa`.
- Release: `debuggable false` مع R8 و`shrinkResources` مفعّلين.
- الإصدار الحالي: `versionCode 18` و`versionName 2.5.1`. تأكد أن آخر رقم في Play Console أقل من 18.

## مفتاح التوقيع
**استخدم ملف التوقيع الأصلي إذا كان هذا التطبيق قد نُشر من قبل.** لا تنشئ مفتاحًا جديدًا عشوائيًا؛ سيمنع تحديث التطبيق المنشور. عند استخدام Play App Signing، استعمل Upload key للرفع، وتأكد أن بصمة App Signing certificate الصحيحة موجودة في assetlinks.

لا ترفع ملف `.jks` أو كلمات المرور إلى GitHub أو داخل ZIP.

### Android Studio
1. ضع المفتاح الأصلي في `android/athar-upload-key.jks` (أو عدّل المسار).
2. انسخ `android/keystore.properties.example` إلى `android/keystore.properties`.
3. املأ `storeFile` و`storePassword` و`keyAlias` و`keyPassword` محليًا. المسار الافتراضي `../athar-upload-key.jks` محسوب من `android/app`.
4. افتح مجلد `android` في Android Studio واعمل Sync ثم ابنِ `bundleRelease` أو `assembleRelease`.
5. Gradle يفشل عمدًا إذا غابت بيانات التوقيع؛ لن ينتج Release غير موقّع.

### GitHub Actions
أضف الأسرار `ANDROID_KEYSTORE_B64`, `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS`, `ANDROID_KEY_PASSWORD` من Settings → Secrets and variables → Actions.
سيبني CI نسخة Debug للاختبار على كل PR. يبني APK وAAB Release موقّعين فقط إذا وُجدت الأسرار الصحيحة، ويتحقق من التوقيع ومن `debuggable=false`.

## قبل النشر
- تأكد من أن `versionCode 18` أعلى من آخر نسخة في Play Console.
- طابق بصمة شهادة التطبيق في `.well-known/assetlinks.json` مع Play Console → App integrity.
- راجع إقرار `USE_FULL_SCREEN_INTENT`؛ Android 14+ يتطلب موافقة المستخدم إذا لم يكن التطبيق مؤهلًا تلقائيًا.
- اختبر الأذان والقبلة والإشعارات والميكروفون والعمل دون اتصال على جهاز فعلي. فحوصات CI لا تستبدل ذلك.
- ملفات Gradle Wrapper غير مضمنة؛ GitHub Actions يثبت Gradle 8.11.1 أثناء البناء.
