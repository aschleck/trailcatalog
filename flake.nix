{
  description = "trailcatalog development environment";

  inputs = {
    nixpkgs.url = "github:NixOS/nixpkgs/nixpkgs-unstable";
    flake-utils.url = "github:numtide/flake-utils";
  };

  outputs = { self, nixpkgs, flake-utils }:
    flake-utils.lib.eachDefaultSystem (system:
      let
        pkgs = import nixpkgs {
          inherit system;
          config = {
            allowUnfree = true;
          };
        };

        reshape = pkgs.reshape.overrideAttrs (old: rec {
          version = "0.11.2";
          src = pkgs.fetchFromGitHub {
            owner = "aschleck";
            repo = "reshape";
            rev = "55821e400e09468bfcf77a1b7c576e2632f9fa10";
            hash = "sha256-7XIYc1gk4YbrT4dG6JMZxMzlQtzS7jeMBbGKI987MMU=";
          };
          cargoDeps = pkgs.rustPlatform.fetchCargoVendor {
            inherit src;
            hash = "sha256-Y9uoza88Zj/8v3L/Onqzo5iy2EeAjeLoREJGwCnECRo=";
          };
          doCheck = with pkgs; lib.meta.availableOn stdenv.hostPlatform postgresqlTestHook;
        });
      in
      {
        devShells.default = pkgs.mkShellNoCC {
          buildInputs = with pkgs; [
            bazel-watcher
            bazelisk
            buildifier
            gdal
            google-cloud-sdk
            imagemagick
            jdk21_headless
            jetbrains.idea
            neovim
            nginx
            nodejs-slim_24
            pnpm
            podman
            postgresql
            python3
            reshape
          ];

          shellHook = ''
            alias bazel=bazelisk
            alias vim=nvim
            export HISTFILESIZE=
            export HISTSIZE=
            export PS1="\[\033[1;32m\][tc:\w]\$\[\033[0m\] "
            if [[ -d "$HOME/Library/Android/sdk" ]]; then
              export ANDROID_HOME="$HOME/Library/Android/sdk"
            fi
          '';
        };
      });
}
