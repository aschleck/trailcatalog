load("@rules_apple//apple:ios.bzl", "ios_application")
load("@rules_apple//apple:resources.bzl", "apple_resource_group")
load("@rules_swift//swift:swift_library.bzl", "swift_library")

package(default_visibility = ["//java/lat/trails:internal"])

ios_application(
    name = "ios",
    bundle_id = "lat.trails.ios",
    families = ["iphone"],
    infoplists = ["Info.plist"],
    minimum_os_version = "17.4",
    resources = [":resources"],
    deps = [":lib"],
)

swift_library(
    name = "lib",
    srcs = glob(["*.swift"]) + ["//java/lat/trails/wire:to_swift"],
    module_name = "TrailsLat",
)

apple_resource_group(
    name = "resources",
    structured_resources = ["//java/lat/trails:app_page"],
)
