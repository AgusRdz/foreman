# Written by scripts/package-manifests.sh for each release; do not edit by hand.
class Foreman < Formula
  desc "Local workspace for running and supervising parallel Claude Code sessions"
  homepage "https://github.com/AgusRdz/foreman"
  version "0.9.37"
  license "MIT"

  on_macos do
    on_arm do
      url "https://github.com/AgusRdz/foreman/releases/download/v0.9.37/foreman-darwin-arm64.tar.gz"
      sha256 "3749e4ce3343ffe382087470d3550067cd71b2cc681e2c831ca7bf495bd19173"
    end
    on_intel do
      url "https://github.com/AgusRdz/foreman/releases/download/v0.9.37/foreman-darwin-x64.tar.gz"
      sha256 "3aa03635d52e731945772fa9f7599c811e0e6a7cfe9edcfb32b3c49525f719c0"
    end
  end

  on_linux do
    on_arm do
      url "https://github.com/AgusRdz/foreman/releases/download/v0.9.37/foreman-linux-arm64.tar.gz"
      sha256 "daaa6b42bb0d8d38b95d069cc009f3e0cb57d826d85cea6bee55885cc087ef9f"
    end
    on_intel do
      url "https://github.com/AgusRdz/foreman/releases/download/v0.9.37/foreman-linux-x64.tar.gz"
      sha256 "8c4a62dfd46f9be9975884beccdf3b22e5dc36f20085ee9307199ed3d021c1ec"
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
