// Local StoreKit testing in the iOS simulator (Joyo Pro In-App Purchase without an Apple account).
//
// Only added by app.config.ts when JOYOARTO_STOREKIT_TEST=1; release builds (build-ios.sh, release-ios.yml) never set
// it, so their project and scheme are untouched. It copies plugins/storekit/JoyoPro.storekit (both Joyo Pro
// subscriptions, group "Joyo Pro", Rp prices of the IDN storefront) next to the app sources and points the JoyoArto
// scheme's Run action at it, with the Release configuration (bundled JS, no Metro). StoreKit reads that file only when Xcode launches the app (Product → Run), not with
// `simctl launch`; see docs/ios-release.md "Testing In-App Purchase in the simulator".
const fs = require("fs");
const path = require("path");
const { withDangerousMod } = require("expo/config-plugins");

const FILE = "JoyoPro.storekit";

module.exports = function withStoreKitTest(config) {
  return withDangerousMod(config, [
    "ios",
    (cfg) => {
      const iosDir = cfg.modRequest.platformProjectRoot;
      const name = cfg.modRequest.projectName;
      fs.copyFileSync(path.join(__dirname, "storekit", FILE), path.join(iosDir, name, FILE));
      const scheme = path.join(iosDir, `${name}.xcodeproj`, "xcshareddata", "xcschemes", `${name}.xcscheme`);
      let xml = fs.readFileSync(scheme, "utf8");
      if (!xml.includes("StoreKitConfigurationFileReference")) {
        // Xcode resolves the reference against the .xcodeproj, so ../<name>/ is ios/<name>/ (checked with Xcode 27.3:
        // other paths are ignored and storekitd logs "No Octane configuration found").
        const ref = `      <StoreKitConfigurationFileReference\n         identifier = "../${name}/${FILE}">\n      </StoreKitConfigurationFileReference>\n$1</LaunchAction>`;
        xml = xml.replace(/^([ \t]*)<\/LaunchAction>/m, ref);
      }
      // Run the Release configuration: the JS is bundled into the app, so no Metro server is needed.
      xml = xml.replace(/(<LaunchAction\s+buildConfiguration\s*=\s*)"Debug"/, '$1"Release"');
      fs.writeFileSync(scheme, xml);
      return cfg;
    },
  ]);
};
