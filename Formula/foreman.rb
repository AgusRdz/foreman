# Written by scripts/package-manifests.sh for each release; do not edit by hand.
class Foreman < Formula
  desc "Local workspace for running and supervising parallel Claude Code sessions"
  homepage "https://github.com/AgusRdz/foreman"
  version "0.9.26"
  license "MIT"

  on_macos do
    on_arm do
      url "https://github.com/AgusRdz/foreman/releases/download/v0.9.26/foreman-darwin-arm64.tar.gz"
      sha256 "107325895eed9894d748b90990a1cfae222597f1b96b370f942cb82ee21d5528"
    end
    on_intel do
      url "https://github.com/AgusRdz/foreman/releases/download/v0.9.26/foreman-darwin-x64.tar.gz"
      sha256 "b0faa4fa2f02136e6e3067f3652a8b6eb55f1b8d8679fe9368d5dc2e3d5928cb"
    end
  end

  on_linux do
    on_arm do
      url "https://github.com/AgusRdz/foreman/releases/download/v0.9.26/foreman-linux-arm64.tar.gz"
      sha256 "808b566767cf31ef54d4a62bff88e1a228a47b3db690bafa8f123ef231362054"
    end
    on_intel do
      url "https://github.com/AgusRdz/foreman/releases/download/v0.9.26/foreman-linux-x64.tar.gz"
      sha256 "96631e2872cd7a4cfa0bd10120488badeab1ddf85bb7b6bab39082313687db93"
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
