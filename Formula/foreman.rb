# Written by scripts/package-manifests.sh for each release; do not edit by hand.
class Foreman < Formula
  desc "Local workspace for running and supervising parallel Claude Code sessions"
  homepage "https://github.com/AgusRdz/foreman"
  version "0.9.15"
  license "MIT"

  on_macos do
    on_arm do
      url "https://github.com/AgusRdz/foreman/releases/download/v0.9.15/foreman-darwin-arm64.tar.gz"
      sha256 "6de5e70887132871297853aeb4775190da9ed55bd13ff18d5e2c4cb78b079627"
    end
    on_intel do
      url "https://github.com/AgusRdz/foreman/releases/download/v0.9.15/foreman-darwin-x64.tar.gz"
      sha256 "beebb54eb0660dafa43149baf73b6d9f65bdcbe939d29659c5dc897571679f34"
    end
  end

  on_linux do
    on_arm do
      url "https://github.com/AgusRdz/foreman/releases/download/v0.9.15/foreman-linux-arm64.tar.gz"
      sha256 "1e10c60e6e9eb62a65520712adda1c86fd616625b5d09137767c0fefee235204"
    end
    on_intel do
      url "https://github.com/AgusRdz/foreman/releases/download/v0.9.15/foreman-linux-x64.tar.gz"
      sha256 "abf32042e4b340e327dab45e0d480c9688cad4085860a35b286091b1d021c8a5"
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
