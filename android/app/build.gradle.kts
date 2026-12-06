plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
    id("com.google.gms.google-services")
}

val startUrl: String = (project.findProperty("tideStartUrl") as String?) ?: "https://hrw.rocks"

android {
    namespace = "rocks.hrw.tide"
    compileSdk = 35

    defaultConfig {
        applicationId = "rocks.hrw.tide"
        minSdk = 26
        targetSdk = 34
        versionCode = 9
        versionName = "0.2.7"
        buildConfigField("String", "TIDE_START_URL", "\"$startUrl\"")
        // Klartext-HTTP nur erlauben, wenn die Start-URL selbst http:// ist (lokale Entwicklung).
        manifestPlaceholders["cleartext"] = startUrl.startsWith("http://").toString()
    }

    buildFeatures {
        buildConfig = true
    }

    buildTypes {
        // Debug wird mit dem automatisch erzeugten Debug-Keystore signiert (~/.android/debug.keystore).
        debug {
            applicationIdSuffix = ""
        }
        release {
            isMinifyEnabled = false
            // Release bewusst mit dem Debug-Schlüssel signiert, bis ein eigener Schlüssel existiert.
            signingConfig = signingConfigs.getByName("debug")
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    kotlinOptions {
        jvmTarget = "17"
    }
}

dependencies {
    implementation("androidx.core:core-ktx:1.13.1")
    implementation("androidx.credentials:credentials:1.5.0")
    implementation("androidx.credentials:credentials-play-services-auth:1.5.0")
    // Push (FCM): Benachrichtigungen auch bei geschlossener App.
    implementation(platform("com.google.firebase:firebase-bom:33.7.0"))
    implementation("com.google.firebase:firebase-messaging")
}
