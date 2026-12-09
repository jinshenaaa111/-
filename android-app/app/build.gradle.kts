plugins {
    id("com.android.application")
}

android {
    namespace = "com.jinnangmiaoji.ddz"
    compileSdk = 34

    defaultConfig {
        applicationId = "com.jinnangmiaoji.ddz"
        minSdk = 24
        targetSdk = 34
        versionCode = 1139
        versionName = "1.1.39"
    }

    signingConfigs {
        create("release") {
            val ksPath = System.getenv("ANDROID_KEYSTORE_PATH")
            if (!ksPath.isNullOrBlank()) {
                storeFile = file(ksPath)
                storePassword = System.getenv("ANDROID_KEYSTORE_PASS") ?: "jinnangmiaoji"
                keyAlias = System.getenv("ANDROID_KEY_ALIAS") ?: "jinnang"
                keyPassword = System.getenv("ANDROID_KEY_PASS") ?: "jinnangmiaoji"
            }
        }
    }

    buildTypes {
        release {
            isMinifyEnabled = false
            isShrinkResources = false
            val ksPath = System.getenv("ANDROID_KEYSTORE_PATH")
            if (!ksPath.isNullOrBlank()) {
                signingConfig = signingConfigs.getByName("release")
            }
        }
        debug {
            isMinifyEnabled = false
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    lint {
        abortOnError = false
    }
}

dependencies {
    // 零第三方依赖，纯原生 Android SDK，保证极小体积与秒级编译
}
