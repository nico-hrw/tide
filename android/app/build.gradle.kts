plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

val startUrl: String = (project.findProperty("tideStartUrl") as String?) ?: "https://hrw.rocks"

android {
    namespace = "rocks.hrw.tide"
    compileSdk = 34

    defaultConfig {
        applicationId = "rocks.hrw.tide"
        minSdk = 26
        targetSdk = 34
        versionCode = 1
        versionName = "0.1.0"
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
