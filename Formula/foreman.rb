# Written by scripts/package-manifests.sh for each release; do not edit by hand.
class Foreman < Formula
  desc "Local workspace for running and supervising parallel Claude Code sessions"
  homepage "https://github.com/AgusRdz/foreman"
  version "0.9.39"
  license "MIT"

  on_macos do
    on_arm do
      url "https://github.com/AgusRdz/foreman/releases/download/v0.9.39/foreman-darwin-arm64.tar.gz"
      sha256 "ede0ad81b292556d8deb4605576edc1ab2c79e0541c2a926fdd27c24c66f3c69"
    end
    on_intel do
      url "https://github.com/AgusRdz/foreman/releases/download/v0.9.39/foreman-darwin-x64.tar.gz"
      sha256 "62e6c20858a7c3bf23aa761d6085df0fa4516dc50d24a10bd50a51aa18101e04"
    end
  end

  on_linux do
    on_arm do
      url "https://github.com/AgusRdz/foreman/releases/download/v0.9.39/foreman-linux-arm64.tar.gz"
      sha256 "4def87b8c69b0a8d7a077ec9d4fad940fec7c3162a1ecbccefaccad67b63c807"
    end
    on_intel do
      url "https://github.com/AgusRdz/foreman/releases/download/v0.9.39/foreman-linux-x64.tar.gz"
      sha256 "f34f91278a9778099581422708189ac858633b679fe14d44bb0bc1300b177282"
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
