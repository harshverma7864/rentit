# Razorpay checkout
-keepattributes *Annotation*,JavascriptInterface
-keepclassmembers class * { @android.webkit.JavascriptInterface <methods>; }
-dontwarn com.razorpay.**
-keep class com.razorpay.** { *; }
-dontwarn proguard.annotation.**
-dontwarn com.google.android.apps.nbu.paisa.inapp.client.api.**
-optimizations !method/inlining/*
