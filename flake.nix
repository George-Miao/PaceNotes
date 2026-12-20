{
  description = "PaceNotes";

  inputs = {
    nixpkgs.url = "github:NixOS/nixpkgs/nixos-unstable";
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
            version = "0.11.2";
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
              hash = "sha256-HE2JoTix4nspjeFUnTKdTOyHjM/uDa9+E2ssznxssE0=";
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
              cp -R .output drizzle $out/lib/pacenotes/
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
                (lib.getBin pkgs.librsvg)
                pkgs.cacert
                app
              ];
              pathsToLink = [
                "/bin"
                "/etc/ssl/certs"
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
          motisBuild = pkgs.writeShellApplication {
            name = "build-patched-motis";
            runtimeInputs = with pkgs; [
              bzip2
              cacert
              cmake
              coreutils
              curl
              gcc13
              git
              ninja
              nodejs_24
              openssh
              pnpm
              pkg-config
              python3
              unzip
            ];
            text = ''
              cache_root="''${XDG_CACHE_HOME:-$HOME/.cache}/pacenotes/motis-v2.11.3"
              source_dir="$cache_root/source"
              build_dir="$cache_root/build"
              patch_file="''${MOTIS_PATCH:-$PWD/motis/patch/osr-32-way-nodes.patch}"
              motis_revision="b228a4519d196d9dd01b5ce80be46e642abc953e"
              osr_revision="a7b2ec2728544304ef1d8397b3042abc8d10f7e7"

              mkdir -p "$cache_root"
              if [[ ! -d "$source_dir/.git" ]]; then
                git clone --branch v2.11.3 --depth 1 \
                  https://github.com/motis-project/motis.git "$source_dir"
              fi

              if [[ "$(git -C "$source_dir" rev-parse HEAD)" != "$motis_revision" ]]; then
                echo "MOTIS source is not at the required revision: $motis_revision" >&2
                exit 1
              fi

              CC=gcc CXX=g++ cmake --compile-no-warning-as-error \
                -S "$source_dir" -B "$build_dir" -GNinja -DCMAKE_BUILD_TYPE=Release

              osr_dir="$source_dir/deps/osr"
              if [[ "$(git -C "$osr_dir" rev-parse HEAD)" != "$osr_revision" ]]; then
                echo "OSR source is not at the required revision: $osr_revision" >&2
                exit 1
              fi

              if git -C "$osr_dir" apply --check "$patch_file"; then
                git -C "$osr_dir" apply "$patch_file"
              elif ! git -C "$osr_dir" apply --reverse --check "$patch_file"; then
                echo "OSR patch does not apply cleanly" >&2
                exit 1
              fi

              CC=gcc CXX=g++ cmake --compile-no-warning-as-error \
                -S "$source_dir" -B "$build_dir" -GNinja -DCMAKE_BUILD_TYPE=Release
              cmake --build "$build_dir" --target motis osr-test --parallel 16
              pnpm --dir "$source_dir/ui" install --frozen-lockfile
              pnpm --dir "$source_dir/ui" run update-api
              pnpm --dir "$source_dir/ui" build
              echo "$build_dir/motis"
            '';
          };
          motisRun = pkgs.writeShellApplication {
            name = "motis";
            runtimeInputs = [ pkgs.coreutils ];
            text = ''
              binary="''${XDG_CACHE_HOME:-$HOME/.cache}/pacenotes/motis-v2.11.3/build/motis"
              if [[ ! -x "$binary" ]]; then
                echo "Run nix run .#motis-build first" >&2
                exit 1
              fi
              exec "$binary" "$@"
            '';
          };
        in
        {
          apps = {
            motis-build = flake-utils.lib.mkApp { drv = motisBuild; };
            motis = flake-utils.lib.mkApp { drv = motisRun; };
          };
          devShells.default = devshell.legacyPackages.${system}.mkShell {
            devshell.name = "pacenotes";
            devshell.packages = [
              pkgs.infisical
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
            motis-build = motisBuild;
            motis = motisRun;
          }
          // lib.optionalAttrs pkgs.stdenv.hostPlatform.isLinux { docker = dockerImage; };
          checks.default = app;
          formatter = pkgs.nixfmt-tree;
        }
      );
}
