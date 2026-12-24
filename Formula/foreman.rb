# Written by scripts/package-manifests.sh for each release; do not edit by hand.
class Foreman < Formula
  desc "Local workspace for running and supervising parallel Claude Code sessions"
  homepage "https://github.com/AgusRdz/foreman"
  version "0.9.23"
  license "MIT"

  on_macos do
    on_arm do
      url "https://github.com/AgusRdz/foreman/releases/download/v0.9.23/foreman-darwin-arm64.tar.gz"
      sha256 "a96840e6b84ede069a7a6e5700c1f87755ce4ca8adcb0fbb811258c9d928a66b"
    end
    on_intel do
      url "https://github.com/AgusRdz/foreman/releases/download/v0.9.23/foreman-darwin-x64.tar.gz"
      sha256 "920f0d52a0158c2720c4c347d430074878fc031b5b991778f4e5390076f64390"
    end
  end

  on_linux do
    on_arm do
      url "https://github.com/AgusRdz/foreman/releases/download/v0.9.23/foreman-linux-arm64.tar.gz"
      sha256 "88d39b8d03464f7508c847cd3fafe633e3773bfde4b6c0ffa8d9b16b6b51639d"
    end
    on_intel do
      url "https://github.com/AgusRdz/foreman/releases/download/v0.9.23/foreman-linux-x64.tar.gz"
      sha256 "04a6a7930eef116c1d3b7f07c6d596b9b597faed273035fb3e2392fd4860f116"
    end
  end

  def install
    libexec.install Dir["*"]
    bin.install_symlink libexec/"foreman"
  end

  def caveats
    <<~EOS
      To finish, add foreman's hooks to Claude Code and start it at every logon:
        foreman install-hooks
        foreman install-autostart
      Then open http://127.0.0.1:7430. Homebrew updates it: brew upgrade agusrdz/foreman/foreman
    EOS
  end

  test do
    assert_match version.to_s, shell_output("#{bin}/foreman version")
  end
end
