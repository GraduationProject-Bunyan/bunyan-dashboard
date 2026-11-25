بُنيان — حزمة النشر على Netlify

افتح START-HERE.html لقراءة دليل الإعداد من المتصفح.

تحتوي هذه الحزمة على واجهة بُنيان العربية المتجاوبة، والمهام والأعضاء
والتحديثات اليومية والملخص الأسبوعي، وإرسال المهام لفرد أو للفريق،
وصندوق الوارد وإيصالات القراءة وروابط واتساب ومزامنة GitHub.

المتطلبات
حساب Netlify وحساب Supabase. استخدم Node.js 22 أو أحدث عند البناء محليًا.

طريقة النشر
1. فك ضغط الملف. ارفع محتويات المجلد bunyan-netlify إلى مستودع GitHub.
   ارفع الملفات والمجلدات الموجودة داخل المجلد، بما فيها package.json
   وnetlify.toml وnetlify/functions وserver وweb وdatabase وscripts.
   ضع package.json وnetlify.toml في جذر المستودع.
2. أنشئ مشروعًا في Supabase. افتح SQL Editor وشغّل database/setup.sql.
3. من Supabase Authentication ثم Users أنشئ حسابًا مؤكد البريد للمدير
   وحدد كلمة مرور قوية. استخدم بريده في BUNYAN_ADMIN_EMAIL أدناه.
4. في Netlify اختر إضافة مشروع ثم Import an existing project واربط
   مستودع GitHub. ملف netlify.toml يحدد إعدادات البناء تلقائيًا.
   أمر البناء npm run build، مجلد النشر dist، ومجلد Functions هو netlify/functions.
5. من إعدادات Environment variables في Netlify أضف القيم التالية.
   تأكد من إتاحتها لنطاق تشغيل Functions، ثم أعد النشر بعد أي تغيير.

SUPABASE_URL
رابط مشروع Supabase مثل https://YOUR_PROJECT.supabase.co

SUPABASE_ANON_KEY
مفتاح anon القديم أو مفتاح publishable الخاص بالمشروع.
هذا المفتاح عام ويستخدمه تسجيل الدخول في المتصفح.

SUPABASE_SERVICE_ROLE_KEY
مفتاح service_role القديم أو secret الخاص بالمشروع.
ضعه كمتغير سري في Netlify لنطاق Functions.
احتفظ به على الخادم. ملف .env.example يحتوي على أسماء وقيم توضيحية فقط.

BUNYAN_ADMIN_EMAIL
البريد المؤكد لحساب مدير اللوحة في Supabase Authentication.

GITHUB_TOKEN
اختياري. رمز قراءة المستودع الخاص بصلاحيات Issues وPull requests.

6. افتح رابط Netlify الناتج. من إعدادات Supabase Authentication
   ثم URL Configuration، اضبط Site URL على رابط Netlify وأضف نفس
   العنوان مع / إلى Redirect URLs لاستعادة كلمات المرور.
7. سجّل الدخول بحساب المدير. أضف الأعضاء من تبويب الفريق، وأنشئ
   لكل منهم حسابًا مؤكدًا في Supabase Authentication بالبريد نفسه.
   شارك معه رابط الموقع ووسيلة الحصول على بيانات دخوله بشكل مناسب.

إرسال المهام
سجّل رقم واتساب الدولي في بيانات العضو. افتح المهمة واضغط إرسال،
واختر عضوًا أو الفريق كله. تظهر المهمة في صندوق الوارد داخل بُنيان.
افتح رابط واتساب وأكّد الإرسال هناك. للفريق كله اختر المجموعة أو
افتح المحادثات الفردية. قراءة بُنيان تخص فتح الرسالة داخل اللوحة.

اختبار محلي اختياري
npm ci
npm run check
npm run build
يمكن تشغيل البيئة الكاملة بواسطة Netlify CLI عبر netlify dev بعد
ربط المشروع وإعداد متغيرات البيئة. ملفات الواجهة تحتاج خادم Functions.

ملاحظات التشغيل
هذه الحزمة تستخدم Supabase Auth وPostgreSQL مع Netlify Functions.
قاعدة بياناتها تبدأ فارغة. بيانات النسخة المستضافة السابقة غير مضمّنة.
لا تتضمن الحزمة كلمات مرور أو مفاتيح حقيقية أو سجل بيانات الفريق.
النشر عبر Import from Git أو Netlify CLI يجهّز Functions.
رفع مجلد HTML فقط عبر Netlify Drop يرفع الواجهة ويحتاج نشر الخادم أيضًا.
الخطوط تستخدم Google Fonts مع بدائل محلية.
استعادة كلمات المرور تتطلب إعداد روابط العودة وخدمة البريد في Supabase.
لوحات Supabase وNetlify وGitHub قد تتغير أسماء قوائمها مع التحديثات.

الأمان
الوصول إلى بيانات PostgreSQL يتم من الخادم بعد التحقق من جلسة Supabase.
يفعّل setup.sql حماية RLS ويمنع الوصول المباشر إلى جدول اللوحة بمفتاح عام.
يتحقق الخادم من دور المدير ومن ملكية التحديثات وإيصالات القراءة.
تتوفر سياسة مراجعة متزامنة للحفظ ومنع تكرار طلب إرسال المهمة نفسه.

التحقق الذي أُجري لهذه الحزمة
نجح البناء وفحص الشيفرة، واختُبر محول Netlify وقاعدة البيانات باستخدام
خدمة بديلة، بما في ذلك الصلاحيات والتزامن وصندوق الوارد وعزل الأسرار.
يتطلب اختبار Netlify وSupabase الفعلي حساباتك وقيم الإعداد الصحيحة.

مراجع رسمية
https://docs.netlify.com/deploy/create-deploys/
https://docs.netlify.com/build/functions/get-started/
https://supabase.com/docs/guides/auth/passwords
https://supabase.com/docs/guides/database/postgres/row-level-security
