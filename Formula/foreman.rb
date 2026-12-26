# Written by scripts/package-manifests.sh for each release; do not edit by hand.
class Foreman < Formula
  desc "Local workspace for running and supervising parallel Claude Code sessions"
  homepage "https://github.com/AgusRdz/foreman"
  version "0.9.30"
  license "MIT"

  on_macos do
    on_arm do
      url "https://github.com/AgusRdz/foreman/releases/download/v0.9.30/foreman-darwin-arm64.tar.gz"
      sha256 "bb6de5b0916e4a6a2f9549ad30244056a3a6860aef6e487ec91c976845e8fe14"
    end
    on_intel do
      url "https://github.com/AgusRdz/foreman/releases/download/v0.9.30/foreman-darwin-x64.tar.gz"
      sha256 "fd4855cac27121d0a8744ec70bc78727791fa2ad05b3be03c92af299b42e8d96"
    end
  end

  on_linux do
    on_arm do
      url "https://github.com/AgusRdz/foreman/releases/download/v0.9.30/foreman-linux-arm64.tar.gz"
      sha256 "bb8a5c1577a785f2a012d9920f9e4fe24016b90f4bf679ba7a16fbc74f6370b3"
    end
    on_intel do
      url "https://github.com/AgusRdz/foreman/releases/download/v0.9.30/foreman-linux-x64.tar.gz"
      sha256 "fd3b9ec4507757c90cbf33ea4684f73df2560d871d1257b72f6ce7403a9d6546"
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
