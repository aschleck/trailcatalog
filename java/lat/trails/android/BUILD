load("@aspect_bazel_lib//lib:copy_to_directory.bzl", "copy_to_directory")
load("@rules_android//android:rules.bzl", "android_binary")
load("@rules_kotlin//kotlin:android.bzl", "kt_android_library")

package(default_visibility = ["//java/lat/trails:internal"])

android_binary(
    name = "android",
    manifest = "AndroidManifest.xml",
    deps = [":lib"],
)

kt_android_library(
    name = "lib",
    srcs = glob(["*.kt"]),
    assets = [":assets"],
    assets_dir = "assets",
    custom_package = "lat.trails.android",
    manifest = "AndroidManifest.xml",
    resource_files = glob(["res/**"]),
    deps = [
        "//java/lat/trails/wire",
        "@android_maven//:androidx_activity_activity",
        "@android_maven//:androidx_browser_browser",
        "@android_maven//:androidx_core_core",
        "@android_maven//:androidx_webkit_webkit",
    ],
)

# assets_dir only takes files under this package's assets/
copy_to_directory(
    name = "assets",
    srcs = ["//java/lat/trails:app_page"],
    replace_prefixes = {"java/lat/trails/app_page/": ""},
)
