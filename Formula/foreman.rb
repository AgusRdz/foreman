# Written by scripts/package-manifests.sh for each release; do not edit by hand.
class Foreman < Formula
  desc "Local workspace for running and supervising parallel Claude Code sessions"
  homepage "https://github.com/AgusRdz/foreman"
  version "0.9.24"
  license "MIT"

  on_macos do
    on_arm do
      url "https://github.com/AgusRdz/foreman/releases/download/v0.9.24/foreman-darwin-arm64.tar.gz"
      sha256 "e7f7d62e04c7d8c5d029de5e976d5ae2f6da4288838f8001deb4468aed869b8b"
    end
    on_intel do
      url "https://github.com/AgusRdz/foreman/releases/download/v0.9.24/foreman-darwin-x64.tar.gz"
      sha256 "52ca931fdbfc1663aa0177b5bb9fa06ccca7ca363d63ff5d763859613d56be7e"
    end
  end

  on_linux do
    on_arm do
      url "https://github.com/AgusRdz/foreman/releases/download/v0.9.24/foreman-linux-arm64.tar.gz"
      sha256 "2562d50541487bae2327ca061568e41b3be475788d51781afa573fdbbd22c6ee"
    end
    on_intel do
      url "https://github.com/AgusRdz/foreman/releases/download/v0.9.24/foreman-linux-x64.tar.gz"
      sha256 "4e04caa7e4ba0c90424e4106282efc270f4852d50df0e4e3f06242e7efe686a3"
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
