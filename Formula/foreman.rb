# Written by scripts/package-manifests.sh for each release; do not edit by hand.
class Foreman < Formula
  desc "Local workspace for running and supervising parallel Claude Code sessions"
  homepage "https://github.com/AgusRdz/foreman"
  version "0.9.27"
  license "MIT"

  on_macos do
    on_arm do
      url "https://github.com/AgusRdz/foreman/releases/download/v0.9.27/foreman-darwin-arm64.tar.gz"
      sha256 "fbdcc31959b6ec6c4b9bda0ebf3576de63a1f4da3f93031e34a505f722a5d4ae"
    end
    on_intel do
      url "https://github.com/AgusRdz/foreman/releases/download/v0.9.27/foreman-darwin-x64.tar.gz"
      sha256 "67351df4c5f6732e0858d0021a5ab5d50d919f872a7886c41de8c6b7602a7f59"
    end
  end

  on_linux do
    on_arm do
      url "https://github.com/AgusRdz/foreman/releases/download/v0.9.27/foreman-linux-arm64.tar.gz"
      sha256 "e131b6cdb570db05a8ab1e3b4c2ae13a798c5e8a3b2f026e30f70cb936da9a88"
    end
    on_intel do
      url "https://github.com/AgusRdz/foreman/releases/download/v0.9.27/foreman-linux-x64.tar.gz"
      sha256 "cef4519c016e426c02087a01930ff5faa16f83ca1799bcf32030a6f0e06b3ce4"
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
