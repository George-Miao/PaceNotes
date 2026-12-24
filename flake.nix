{
  description = "PaceNotes";

  inputs = {
    nixpkgs.url = "nixpkgs";
    devshell = {
      url = "github:numtide/devshell";
      inputs.nixpkgs.follows = "nixpkgs";
    };
    flake-utils.url = "github:numtide/flake-utils";
  };

  outputs =
    {
      self,
      nixpkgs,
      devshell,
      flake-utils,
    }:
    flake-utils.lib.eachSystem
      [
        "aarch64-darwin"
        "aarch64-linux"
        "x86_64-linux"
      ]
      (
        system:
        let
          pkgs = import nixpkgs { inherit system; };
          inherit (pkgs) lib;
          pnpm = pkgs.pnpm_11;
          previewFonts = pkgs.makeFontsConf {
            fontDirectories = [
              pkgs.inter
              pkgs.noto-fonts-cjk-sans
            ];
          };
          app = pkgs.stdenvNoCC.mkDerivation (finalAttrs: {
            pname = "pacenotes";
            version = "0.12.0";
            src = lib.cleanSourceWith {
              src = ./app;
              filter =
                path: type:
                let
                  name = baseNameOf path;
                in
                type != "directory"
                || !(builtins.elem name [
                  "node_modules"
                  ".output"
                  "coverage"
                  "test-results"
                  "playwright-report"
                ]);
            };
            nativeBuildInputs = [
              pkgs.nodejs_24
              pkgs.pnpmConfigHook
              pnpm
            ];
            pnpmDeps = pkgs.fetchPnpmDeps {
              inherit (finalAttrs) pname version src;
              inherit pnpm;
              fetcherVersion = 4;
              hash = "sha256-icEq53wjT+QmXYn7IrOE8I5ySPFFegYEDtDamALVMbs=";
            };
            preBuild = ''
              # pnpmConfigHook skips scripts and can omit root binary links.
              # Reinstall from its offline store with approved builds enabled.
              rm -rf node_modules
              pnpm install --offline --frozen-lockfile
              test -x node_modules/.bin/vite
            '';
            buildPhase = ''
              runHook preBuild
              pnpm build
              runHook postBuild
            '';
            installPhase = ''
              runHook preInstall
              mkdir -p $out/lib/pacenotes
              cp -R .output drizzle snapshots $out/lib/pacenotes/
              runHook postInstall
            '';
            doCheck = true;
            checkPhase = ''
              runHook preCheck
              ${lib.getExe pkgs.biome} check .
              pnpm test
              runHook postCheck
            '';
          });
          dockerImage = pkgs.dockerTools.buildLayeredImage {
            name = "pacenotes";
            tag = "nix";
            contents = pkgs.buildEnv {
              name = "pacenotes-root";
              paths = [
                pkgs.nodejs_24
                (lib.getBin pkgs.curl)
                motis
                (lib.getBin pkgs.librsvg)
                pkgs.cacert
                app
              ];
              pathsToLink = [
                "/bin"
                "/etc/ssl/certs"
                "/share/licenses/motis"
                "/lib/pacenotes"
              ];
            };
            fakeRootCommands = ''
              mkdir -p var/lib/pacenotes
              chown 1000:1000 var/lib/pacenotes
              chmod 0700 var/lib/pacenotes
            '';
            config = {
              WorkingDir = "/lib/pacenotes";
              User = "1000:1000";
              Volumes = {
                "/var/lib/pacenotes" = { };
              };
              Env = [
                "NODE_ENV=production"
                "PACENOTES_MEDIA_DIR=/var/lib/pacenotes"
                "FONTCONFIG_FILE=${previewFonts}"
                "NODE_OPTIONS=--use-openssl-ca"
                "SSL_CERT_DIR=/etc/ssl/certs"
                "SSL_CERT_FILE=/etc/ssl/certs/ca-bundle.crt"
                "PORT=3000"
              ];
              Cmd = [
                "/bin/node"
                ".output/start.mjs"
              ];
              ExposedPorts = {
                "3000/tcp" = { };
              };
            };
          };
          motis = pkgs.stdenvNoCC.mkDerivation (finalAttrs: {
            pname = "motis";
            version = "2.11.4";
            src =
              let
                releases = {
                  x86_64-linux = {
                    platform = "linux-amd64";
                    sha256 = "b521bb29c961a3b994ff4dac663778ba64fee7b4cfaf3f2b20ff1d5e1d15e0dc";
                  };
                  aarch64-linux = {
                    platform = "linux-arm64";
                    sha256 = "76f41df5bb4db14ccd163dad0a23dd85bebbb9f21a9736834e9b3d4201080f3b";
                  };
                  aarch64-darwin = {
                    platform = "macos-arm64";
                    sha256 = "02753c7e6487beaede33b7ea1b37e6349cb5387de8be8c35be7137d55c7da9d7";
                  };
                };
                inherit (releases.${system}) platform sha256;
              in
              pkgs.fetchurl {
                url = "https://github.com/motis-project/motis/releases/download/v${finalAttrs.version}/motis-${platform}.tar.bz2";
                inherit sha256;
              };
            sourceRoot = ".";
            installPhase = ''
              mkdir -p "$out/bin"
              cp -R motis ui tiles-profiles "$out/bin/"
              install -Dm644 ${
                pkgs.fetchurl {
                  url = "https://raw.githubusercontent.com/motis-project/motis/v${finalAttrs.version}/LICENSE";
                  sha256 = "324ca3676cf7b59f0edb0fa2d8b4327957e8241c6782fc4bd812804bee30fe4f";
                }
              } "$out/share/licenses/motis/LICENSE"
            '';
            meta.mainProgram = "motis";
          });
        in
        {
          apps = {
            motis = flake-utils.lib.mkApp { drv = motis; };
          };
          devShells.default = devshell.legacyPackages.${system}.mkShell {
            devshell.name = "pacenotes";
            devshell.packages = [
              pkgs.infisical
              motis
              (lib.getBin pkgs.curl)
              pkgs.nodejs_24
              pkgs.typescript
              (lib.getBin pkgs.librsvg)
              pnpm
              (lib.getBin pkgs.postgresql_18)
              pkgs.docker-compose
            ];
            env = [
              {
                name = "FONTCONFIG_FILE";
                value = previewFonts;
              }
              {
                name = "PLAYWRIGHT_BROWSERS_PATH";
                value = pkgs.playwright-driver.browsers;
              }
              {
                name = "PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD";
                value = "1";
              }
              {
                name = "PATH";
                prefix = "app/node_modules/.bin";
              }
            ];
          };
          packages = {
            default = app;
            inherit motis;
          }
          // lib.optionalAttrs pkgs.stdenv.hostPlatform.isLinux { docker = dockerImage; };
          checks.default = app;
          formatter = pkgs.nixfmt-tree;
        }
      );
}
