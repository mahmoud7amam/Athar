# توقيع نسخة Release لأَثَر

- لا تنشئ مفتاحًا جديدًا إذا سبق نشر التطبيق؛ استخدم ملف التوقيع الأصلي.
- ضع ملف المفتاح محليًا في `android/athar-upload-key.jks`.
- انسخ `android/keystore.properties.example` إلى `android/keystore.properties` واملأ القيم محليًا.
- افتح مشروع `android` في Android Studio ثم ابنِ `bundleRelease` أو `assembleRelease`.
- يمنع Gradle بناء Release إذا غاب الملف أو بيانات التوقيع.

GitHub Actions Secrets المطلوبة:
`ANDROID_KEYSTORE_B64`, `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS`, `ANDROID_KEY_PASSWORD`.

استخدم مفتاح الرفع الأصلي عند استخدام Play App Signing. بصمة TWA في `.well-known/assetlinks.json` يجب أن تطابق شهادة التطبيق التي يثبتها Play، وليست بالضرورة شهادة مفتاح الرفع. لا تغيّر البصمة من غير التحقق في Play Console → App integrity.

تذكير: راجع إقرار `USE_FULL_SCREEN_INTENT` في Play Console؛ يطلب Android 14+ موافقة المستخدم للتطبيقات غير المؤهلة تلقائيًا.
