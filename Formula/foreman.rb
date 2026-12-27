# Written by scripts/package-manifests.sh for each release; do not edit by hand.
class Foreman < Formula
  desc "Local workspace for running and supervising parallel Claude Code sessions"
  homepage "https://github.com/AgusRdz/foreman"
  version "0.9.35"
  license "MIT"

  on_macos do
    on_arm do
      url "https://github.com/AgusRdz/foreman/releases/download/v0.9.35/foreman-darwin-arm64.tar.gz"
      sha256 "e00ccdff2b9a7d679a4bc6930a6e399739b54e3eb1f558631ae775f4af2ce75b"
    end
    on_intel do
      url "https://github.com/AgusRdz/foreman/releases/download/v0.9.35/foreman-darwin-x64.tar.gz"
      sha256 "770663fa5070e6e83eeeb46e8994870795b645f81fc59af5b0f9eb4d5b9ac545"
    end
  end

  on_linux do
    on_arm do
      url "https://github.com/AgusRdz/foreman/releases/download/v0.9.35/foreman-linux-arm64.tar.gz"
      sha256 "f4f19b23fb9de4fe8cd9d03c19a5b4d235b547cea8864241040845984ea740d8"
    end
    on_intel do
      url "https://github.com/AgusRdz/foreman/releases/download/v0.9.35/foreman-linux-x64.tar.gz"
      sha256 "5f655fe4f9385892752945d8d3596083386bbb9c3f622fd4bd1bcb89280443d6"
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
