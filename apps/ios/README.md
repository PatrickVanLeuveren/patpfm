# apps/ios

Native iPhone app (Swift + SwiftUI). Uses a Swift client generated from `docs/openapi.yaml`
(which `packages/api-contract` keeps in step with its schemas) and tokens exported from
`packages/design-tokens`.

The iPhone app is the "glance and act" surface: free-to-spend, upcoming payments,
nudges via push notifications, home-screen widgets.

This folder is not part of the pnpm workspace; it is built with Xcode / `xcodebuild`.

Status: not yet implemented.
