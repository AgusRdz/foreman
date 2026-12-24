# Written by scripts/package-manifests.sh for each release; do not edit by hand.
class Foreman < Formula
  desc "Local workspace for running and supervising parallel Claude Code sessions"
  homepage "https://github.com/AgusRdz/foreman"
  version "0.9.21"
  license "MIT"

  on_macos do
    on_arm do
      url "https://github.com/AgusRdz/foreman/releases/download/v0.9.21/foreman-darwin-arm64.tar.gz"
      sha256 "5e988f7b4a1875a1084d0b67c71ca3bf15ef48004fe50c0c0d371496e6471bcf"
    end
    on_intel do
      url "https://github.com/AgusRdz/foreman/releases/download/v0.9.21/foreman-darwin-x64.tar.gz"
      sha256 "b74d932605eb6b8066e5562c53e78910b02f1c7345ef43f80cccbea06400ae33"
    end
  end

  on_linux do
    on_arm do
      url "https://github.com/AgusRdz/foreman/releases/download/v0.9.21/foreman-linux-arm64.tar.gz"
      sha256 "b2953cb61fb45c150f867d35bbf706c1e6f93b06ce28352f38245ab6f3e93f5a"
    end
    on_intel do
      url "https://github.com/AgusRdz/foreman/releases/download/v0.9.21/foreman-linux-x64.tar.gz"
      sha256 "adcccc7a743976aa8488387076bd978582272a7ce14361f718ef2ae93d6559ad"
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
